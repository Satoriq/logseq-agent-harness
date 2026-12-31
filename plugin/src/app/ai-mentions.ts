import { MENTION_PROMPT } from '../../../core/src/contracts/mode-prompts.ts';
import { effortForLabel } from '../../../core/src/contracts/default-model.ts';
import { DEFAULT_CLAUDE_GOAL, readClaudeGoal } from '../../../core/src/contracts/chat-commands.ts';
import { OWN_MODEL, DEFAULT_OPTIONS } from '../../../core/src/contracts/chat-memory.ts';
import { NATIVE_CHAT_MODEL } from '../engine/gpu/native-huggingface-runtime.ts';
import { NativeAiAutomation } from '../engine/native-ai-automation.ts';
import type { NativeHuggingFaceChat } from '../engine/native-huggingface-chat.ts';
import { PluginEngineReadOnlyTools } from '../engine/read-only/index.ts';
import type { ModelChoice, ProviderInfo } from '../contracts/plugin-contracts.ts';
import { aiApprovalDefaults } from '../settings/approval-preferences.ts';
import { appAccessFrom } from '../settings/app-access.ts';
import { pagesWithoutChats } from '../../../core/src/tools/past-chat-access.ts';
import { chatHistoryAccess } from '../settings/plugin-settings-schema/chat-history-settings.ts';
import { aiTagNameForSetting } from '../settings/plugin-settings-schema/ai-tag-settings.ts';
import {
  mentionModels,
  memoryAutoForSetting,
  memoryWordsForSetting,
  OFF,
  pickFor,
} from '../settings/plugin-settings-schema/index.ts';
import { log } from '../shared/logger.ts';
import { OrchestratorAiRelay } from './orchestrator-ai-relay.ts';
import { providerLocality } from './orchestrator-note-search.ts';
import type { OrchestratorNoteSearch } from './orchestrator-note-search.ts';
import type { LocalModels } from './browser-local/local-models.ts';
import type { GraphNoteIndex, NoteIndex } from './browser-local/note-index.ts';
import type { OrchestratorClient } from '../transport/orchestrator-client/index.ts';
import {
  activeGraphName,
  currentOrchestratorClient,
  currentSettings,
  editingState,
  loadPrivacySnapshot,
} from './logseq-host.ts';
import { blockText } from './logseq-entity-utils.ts';
import { writeLocalReply } from './local-reply.ts';
import type { ReplyEditor } from './local-reply.ts';
import { logseqWriteEditors } from './logseq-write-editors.ts';
import { PLUGIN_ENGINE_CHAT_PROVIDER } from './plugin-engine-chat-client-constants.ts';

const { metadataEditor, updateEditor, blockEditor } = logseqWriteEditors;
const logseqReplyEditor: ReplyEditor = {
  insertChild: async (parentUuid, text) =>
    (await logseq.Editor.insertBlock(parentUuid, text, { sibling: false }))?.uuid ?? null,
  setProperty: (uuid, property, value) => metadataEditor.upsertBlockProperty(uuid, property, value),
  updateText: (uuid, text) => updateEditor.updateBlock(uuid, text),
  remove: (uuid) => blockEditor.removeBlock(uuid),
};

type ChangedBlock = { uuid?: unknown; title?: unknown; content?: unknown };

type AiMentionsOptions = {
  nativeSystemPrompt: () => Promise<string>;
  chat: NativeHuggingFaceChat;
  localModels: LocalModels;
  noteIndex: NoteIndex;
  orchestratorSearch: OrchestratorNoteSearch;
  syncPrivacy: () => Promise<void>;
  /** The providers the settings page last listed. */
  providers: () => readonly ProviderInfo[];
};

/** @ai's model and web search, under their 0.30.124 names, or their earlier worker* names. */
function aiModelSetting(): string | undefined {
  const { aiModel, workerModel } = currentSettings();
  return aiModel ?? workerModel;
}

function aiWebSetting(): boolean {
  const { aiWebSearch, workerWeb } = currentSettings();
  return (aiWebSearch ?? workerWeb) === true;
}

export function mentionPrompt(): string {
  const text = currentSettings().aiPrompt?.trim();
  return text?.length ? text : MENTION_PROMPT;
}

/** Answers notes that mention @ai, with the browser-local or the Orchestrator model the settings name. */
export class AiMentions {
  readonly #options: AiMentionsOptions;
  readonly #relay: OrchestratorAiRelay;
  #native: { graph: string; automation: NativeAiAutomation } | null = null;

  constructor(options: AiMentionsOptions) {
    this.#options = options;
    this.#relay = new OrchestratorAiRelay({
      send: (notes) => this.#sendToOrchestrator(notes),
      editingBlock: editingState,
      editingText: () => logseq.Editor.getEditingBlockContent(),
      checkEdits: async (ids) => currentOrchestratorClient()?.checkAiEdits(ids),
      readText: async (uuid) => blockText(await logseq.Editor.getBlock(uuid)),
      onError: (error) => {
        log.warn('could not send @ai notes to the Orchestrator', error);
        void logseq.UI.showMsg(
          'Could not send @ai. Check the Orchestrator connection and Default @ai model, then edit the block to retry.',
          'warning',
        );
      },
    });
  }

  blocksChanged(blocks: readonly ChangedBlock[], uuids: readonly string[]): void {
    if (this.#nativeModel() !== null) {
      void this.#nativeForActiveGraph()
        .then((automation) => automation.enqueue(uuids))
        .catch((error) => log.warn('native @ai setup failed', error));
    } else if (aiModelSetting() && aiModelSetting() !== OFF) {
      this.#relay.noteChanged(
        blocks.map((block) => ({
          uuid: block.uuid,
          text: block.title === '' ? block.content : (block.title ?? block.content),
        })),
      );
    }
  }

  /** The Orchestrator holds its @ai model and web search itself; they must match the settings. */
  async syncOrchestratorSettings(): Promise<void> {
    const orchestrator = currentOrchestratorClient();
    if (!orchestrator) return;

    const settings = currentSettings();
    const goal = readClaudeGoal({
      runs: Number(settings.claudeGoalRuns ?? DEFAULT_CLAUDE_GOAL.runs),
      report: settings.claudeGoalReport ?? DEFAULT_CLAUDE_GOAL.report,
      finish: settings.claudeGoalFinish ?? DEFAULT_CLAUDE_GOAL.finish,
      criteria: settings.claudeGoalCriteria ?? '',
    });

    if (goal) {
      await orchestrator.saveClaudeGoal(goal).catch((error) => log.warn('Could not sync Claude goal settings', error));
    } else {
      void logseq.UI.showMsg(
        'Claude goal settings were not saved. Check the run limit and keep completion criteria within 1,000 characters.',
        'warning',
      );
    }

    await this.#syncPrompt(orchestrator).catch((error) => log.warn('Could not set the @ai prompt', error));
    await syncAiTag(orchestrator);
    await orchestrator
      .saveAppAccess(appAccessFrom(currentSettings()))
      .catch((error) => log.warn('could not set what connected apps may change', error));
    await orchestrator
      .saveWorkerAuto(aiApprovalDefaults(settings))
      .catch((error) => log.warn('Could not sync @ai permissions', error));
    const worker = this.#orchestratorModel();
    await orchestrator
      .saveWorker(worker && { ...worker, effort: effortForLabel(settings.aiEffort) })
      .catch((error) => log.warn('could not set the Orchestrator @ai model', error));
    await orchestrator.saveWorkerWeb(aiWebSetting()).catch((error) => log.warn('could not set @ai web search', error));
    await syncChatHistory(orchestrator).catch((error) => log.warn('Could not sync the access to past chats', error));
    await this.#syncChatMemory(orchestrator);
  }

  async #syncPrompt(orchestrator: OrchestratorClient) {
    const text = mentionPrompt();

    if ((await orchestrator.modePrompt('mention')) !== text && text === mentionPrompt()) {
      await orchestrator.saveModePrompt('mention', text);
    }
  }

  async #syncChatMemory(orchestrator: OrchestratorClient): Promise<void> {
    const { summarizeCloud, summarizeLocal, memoryLimit, memoryModel } = currentSettings();
    const fixed = memoryModel && memoryModel !== OWN_MODEL;
    const model = fixed
      ? pickFor(
          this.#options.providers().filter((p) => p.id !== PLUGIN_ENGINE_CHAT_PROVIDER),
          memoryModel,
        )
      : null;
    await orchestrator
      .saveChatMemory({
        cloud: (!fixed || !!model) && summarizeCloud !== false,
        local: (!fixed || !!model) && summarizeLocal === true,
        limit: memoryLimit === 'Off' ? 0 : Number(memoryLimit ?? DEFAULT_OPTIONS.limit),
        model,
      })
      .catch((error) => log.warn('Could not sync chat memory', error));
    // The Orchestrator builds every prompt, so it keeps the memory budget too.
    await orchestrator
      .saveMemoryWords(memoryWordsForSetting(currentSettings().memoryWords))
      .catch((error) => log.warn('could not set the memory budget', error));
    await orchestrator
      .saveMemoryAuto(memoryAutoForSetting(currentSettings().memorySaving))
      .catch((error) => log.warn('could not set how memories are saved', error));
  }

  clearPending(): void {
    this.#relay.clear();
  }

  /** Stops the browser-local answers made for an earlier graph or privacy policy. */
  stopNative(): void {
    this.#native?.automation.stop();
    this.#native = null;
  }

  /** The browser-local model the setting names. A stale Orchestrator choice disables it rather than falling back. */
  #nativeModel(): string | null {
    const selected = aiModelSetting();
    if (selected === OFF) return null;

    const { chat, localModels } = this.#options;
    if (!selected) return localModels.isInstalled(NATIVE_CHAT_MODEL.id) ? NATIVE_CHAT_MODEL.id : null;

    const named = chat
      .models()
      .filter((model) => localModels.isInstalled(model.id))
      .find((model) => selected === model.label || selected.endsWith(` · ${model.label}`));
    return named?.id ?? null;
  }

  /** @ai's Orchestrator model (Claude, Codex…), when the setting names one the Orchestrator offers. */
  #orchestratorModel(providers = this.#options.providers()): (ModelChoice & { fast?: boolean }) | null {
    const selected = aiModelSetting();
    if (!selected || selected === OFF) return null;

    const target = pickFor(
      mentionModels(providers).filter((provider) => provider.id !== PLUGIN_ENGINE_CHAT_PROVIDER),
      selected,
    );
    if (target?.provider !== 'codex' || currentSettings().aiCodexFast !== true) return target;

    const model = providers.find((p) => p.id === 'codex')?.models.find((m) => m.id === target.model);
    return model?.supportsFast ? { ...target, fast: true } : target;
  }

  async #syncWorker(orchestrator: OrchestratorClient, target: ModelChoice & { fast?: boolean }) {
    const settings = currentSettings();
    const saved = await orchestrator.settings();
    if (!saved.writable) throw new Error('The Orchestrator cannot write @ai replies to this graph');

    const auto = aiApprovalDefaults(settings);
    const web = aiWebSetting();
    const effort = effortForLabel(settings.aiEffort);
    await syncWorkerApproval(orchestrator, saved, auto);

    // Awaited, so an answer never starts with an access that was just switched off.
    if (saved.chatHistory) await syncChatHistory(orchestrator);

    await this.#syncPrompt(orchestrator);
    if (saved.workerWeb !== web) await orchestrator.saveWorkerWeb(web);

    await syncWorkerModel(orchestrator, saved, { ...target, effort });
  }
  async #sendToOrchestrator(notes: readonly { uuid: string; text: string }[]): Promise<void> {
    const orchestrator = currentOrchestratorClient();
    const selected = aiModelSetting();
    if (!selected || selected === OFF || this.#nativeModel()) return;
    if (!orchestrator) throw new Error('Orchestrator unavailable for @ai');

    await this.#options.syncPrivacy();
    const target = this.#orchestratorModel() ?? this.#orchestratorModel(await orchestrator.providers());
    if (!target) throw new Error('The selected @ai model is unavailable');

    await this.#syncWorker(orchestrator, target);

    const found =
      target.provider === 'codex' || target.provider === 'claude'
        ? {}
        : await this.#options.orchestratorSearch.findForNotes(notes, providerLocality(target.provider));
    if (selected !== aiModelSetting()) return;

    return sendUnchanged(orchestrator, notes, found);
  }
  async #nativeForActiveGraph(): Promise<NativeAiAutomation> {
    const index = await this.#options.noteIndex.forActiveGraph();

    if (this.#native?.graph !== index.graph) {
      this.#native = { graph: index.graph, automation: this.#createAutomation(index) };
    }

    return this.#native.automation;
  }

  #createAutomation({ graph, nativeGraph, policy }: GraphNoteIndex): NativeAiAutomation {
    const ensureGraph = async (): Promise<void> => {
      if ((await activeGraphName()) !== graph) throw new Error('The active graph changed while @ai was running.');
    };

    // The same privacy-filtered, reference-redacted rendering as the native get_page tool.
    const pageReader = new PluginEngineReadOnlyTools({
      ...{ reader: nativeGraph, policy, ensureGraph },
      withheldPages: () => pagesWithoutChats(chatHistoryAccess(currentSettings()).mentions),
    });
    return new NativeAiAutomation({
      pageOutline: (pageId) => pageReader.pageOutline(pageId, { locality: 'local' }),
      graph: nativeGraph,
      policy,
      ensureGraph,
      chat: this.#options.chat,
      systemPrompt: async () => [await this.#options.nativeSystemPrompt(), mentionPrompt()].join('\n\n'),
      model: () => this.#nativeModel(),
      bannedWords: async () => (await loadPrivacySnapshot(graph)).bannedWords,
      // The automation hands over inert plain text (no tags, links, refs,
      // properties, macros, images or HTML), so Logseq stores words only.
      appendReply: (sourceUuid, text) =>
        writeLocalReply({ editor: logseqReplyEditor, graph: nativeGraph, policy }, sourceUuid, text),
      // Logseq saves a block while it is typed; answer only once the user has left it.
      editingBlock: editingState,
      editingText: () => logseq.Editor.getEditingBlockContent(),
      quietMs: 50,
      onError: (error) => log.warn('native @ai failed', error),
    });
  }
}

async function syncChatHistory(orchestrator: OrchestratorClient): Promise<void> {
  const { mentions, jobs } = chatHistoryAccess(currentSettings());
  await orchestrator.saveChatHistory({ mentions, jobs });
}

async function syncAiTag(orchestrator: OrchestratorClient): Promise<void> {
  const { aiTagEnabled, aiTagName } = currentSettings();
  await orchestrator
    .saveAiTagEnabled(aiTagEnabled !== false)
    .catch((error) => log.warn('could not set automatic AI tagging', error));
  const name = aiTagNameForSetting(aiTagName);

  if (name !== null) {
    await orchestrator.saveAiTagName(name).catch((error) => log.warn('could not set the AI tag', error));
  }
}

type SavedSettings = Awaited<ReturnType<OrchestratorClient['settings']>>;

async function syncWorkerApproval(
  orchestrator: OrchestratorClient,
  saved: SavedSettings,
  auto: ReturnType<typeof aiApprovalDefaults>,
) {
  const previous = saved.workerAuto;

  if (
    !previous ||
    previous.writes !== auto.writes ||
    previous.edits !== auto.edits ||
    previous.deletes !== auto.deletes
  ) {
    await orchestrator.saveWorkerAuto(auto);
  }
}

async function syncWorkerModel(
  orchestrator: OrchestratorClient,
  saved: SavedSettings,
  target: ModelChoice & { fast?: boolean; effort: ReturnType<typeof effortForLabel> },
) {
  const { effort } = target;

  if (
    saved.worker?.provider !== target.provider ||
    saved.worker.model !== target.model ||
    Boolean(saved.worker.fast) !== Boolean(target.fast) ||
    (saved.worker.effort ?? 'auto') !== effort
  ) {
    await orchestrator.saveWorker(target);
  }
}

async function matchesEditor(uuid: string, text: string) {
  const editing = await editingState();
  return editing !== true && (editing !== uuid || (await logseq.Editor.getEditingBlockContent()) === text);
}

async function sendUnchanged(
  orchestrator: OrchestratorClient,
  notes: readonly { uuid: string; text: string }[],
  results: NonNullable<Parameters<OrchestratorClient['graphEvents']>[1]>,
) {
  const found = { ...results };
  const ready: string[] = [];

  for (const { uuid, text } of notes) {
    const matches = await matchesEditor(uuid, text);
    if (matches && blockText(await logseq.Editor.getBlock(uuid)) === text) ready.push(uuid);
    else delete found[uuid];
  }

  if (ready.length) await orchestrator.graphEvents(ready, found);
}

import { toolsForContext } from '../../../core/src/tools/tool-examples.ts';
import { PromptReceipts } from '../../../core/src/prompts/prompt-receipts.ts';
import { toolSchemas } from '../engine/tool-loop/index.ts';
import type {
  ChatMeta,
  ChatState,
  InstructionsState,
  ProviderInfo,
  SettingsState,
  ShareState,
} from '../contracts/plugin-contracts.ts';
import type {
  OrchestratorClient,
  CardAnswer,
  ChatSubscriber,
  SendInput,
} from '../transport/orchestrator-client/index.ts';
import {
  ORCHESTRATOR_EVENT,
  eventBody,
  type OrchestratorEventBody,
} from '../../../core/src/contracts/orchestrator-events.ts';
import { isEngineChatId } from '../engine/chat-store/index.ts';
import type { EngineChatMetadata } from '../engine/chat-store/index.ts';
import type { PluginEngineNativeReadOnlyRuntime } from '../engine/native-read-only-runtime/index.ts';

import { pluginEnginePromptCharacterBudget, searchedProject } from '../engine/turn-runner/index.ts';
import { omitUndefined } from '../../../core/src/shared/objects.ts';
import type { ApprovalUserDecision } from '../../../core/src/contracts/approval.ts';
import { MAX_USER_INSTRUCTION_CHARS } from '../../../core/src/prompts/user-instructions.ts';
import { MAX_SYSTEM_RULES_CHARS } from '../../../core/src/prompts/rule-overrides.ts';
import { PLUGIN_ENGINE_NATIVE_READ_ONLY_BASE_SYSTEM_PROMPT } from '../engine/native-system-prompt.ts';
import { PLUGIN_ENGINE_CHAT_PROVIDER, PLUGIN_ENGINE_CHAT_TEXT } from './plugin-engine-chat-client-constants.ts';
import { EngineChatEvents } from './plugin-engine-chat/chat-events.ts';
import { EngineChatReviews } from './plugin-engine-chat/chat-reviews.ts';
import { runLocalTurn } from './plugin-engine-chat/local-turn.ts';
import { followedNotes, previewFollowedNotes } from './plugin-engine-chat/followed-notes.ts';
import { checkedQuestionImages } from './plugin-engine-chat/send-checks.ts';
import type { ActiveTurn, NativeReviewHooks, PluginEngineChatClientOptions } from './plugin-engine-chat/types.ts';
import type { HandOffMessage } from '../panel/chat-handoff.ts';

export { PLUGIN_ENGINE_CHAT_PROVIDER } from './plugin-engine-chat-client-constants.ts';
export type { PluginEngineChatClientOptions } from './plugin-engine-chat/types.ts';

type EngineChatMeta = Omit<EngineChatMetadata, 'version' | 'messageCount'>;

// A coarse character budget for the turn runner and tool loop (4,096 tokens are
// reserved, the rest is ~3 characters per token, about 49k characters). The
// browser-local transport then fits the request exactly into the model's
// 1,536-token prompt limit with the model's own tokenizer, trimming note
// context, then old history, then long tool results.
export const PLUGIN_ENGINE_CHAT_CONTEXT_TOKENS = 20_480;

const NO_AUTO_APPROVE = { writes: false, edits: false, deletes: false } as const;

function nativeTurnId(): string {
  const id = globalThis.crypto?.randomUUID?.();
  if (!id || !isEngineChatId(id)) throw new Error('secure UUID generation is unavailable for Plugin engine turns');

  return id;
}

/**
 * In-process implementation of the panel contract for the DB-native plugin.
 * It never proxies a normal panel action through Orchestrator HTTP. Its append tool
 * is available only through the reviewed native runtime supplied by the host.
 */
export class PluginEngineChatClient {
  readonly mode = 'direct' as const;
  readonly #options: Required<Pick<PluginEngineChatClientOptions, 'contextTokens' | 'createTurnId'>> &
    PluginEngineChatClientOptions;
  readonly #events: EngineChatEvents;
  readonly #reviews: EngineChatReviews;
  #runtime: PluginEngineNativeReadOnlyRuntime | null = null;
  #runtimePromise: Promise<PluginEngineNativeReadOnlyRuntime> | null = null;

  readonly #active = new Map<string, ActiveTurn>();
  /** When each chat's latest reply is over, also after a failure. */
  readonly #completions = new Map<string, Promise<void>>();
  #modelByChat = new Map<string, { model: string; effort: SendInput['effort'] }>();

  #privacyUpdating = false;

  constructor(options: PluginEngineChatClientOptions) {
    if (!options || typeof options.createRuntime !== 'function' || typeof options.models !== 'function') {
      throw new Error('Plugin engine chat client requires a runtime factory and local model catalog');
    }

    const contextTokens = options.contextTokens ?? PLUGIN_ENGINE_CHAT_CONTEXT_TOKENS;
    pluginEnginePromptCharacterBudget(contextTokens);
    const now = options.now ?? Date.now;
    this.#options = { ...options, contextTokens, createTurnId: options.createTurnId ?? nativeTurnId };
    this.#events = new EngineChatEvents(now);
    this.#reviews = new EngineChatReviews({
      events: this.#events,
      activeTurn: (chatId) => this.#active.get(chatId),
      createId: options.createApprovalId ?? nativeTurnId,
      now,
    });
  }

  /** Lets the legacy panel consume this strictly limited adapter without changing its Orchestrator default. */
  asOrchestratorClient(): OrchestratorClient {
    return this as unknown as OrchestratorClient;
  }

  /** Explicit route preflight: policy/schema only, no chat and no model call. */
  async prepare(): Promise<void> {
    await this.#runtimeFor();
  }

  async health(): Promise<{ ok: boolean; version: string; scope: string }> {
    await this.#runtimeFor();
    return { ok: true, version: 'plugin-engine-beta', scope: 'plugin-engine' };
  }

  nativeQwenStatus(model?: string): 'unavailable' | 'not-prepared' | 'preparing' | 'ready' {
    return this.#options.nativeQwen?.status(model) ?? 'unavailable';
  }

  async restartNativeQwen(model?: string): Promise<void> {
    this.#assertNoActiveTurns('native Qwen');
    const nativeQwen = this.#options.nativeQwen;
    if (!nativeQwen) throw new Error('Native Qwen controls are unavailable.');

    await nativeQwen.restart(model);
  }

  async providers(): Promise<ProviderInfo[]> {
    await this.#runtimeFor();
    const models = await this.#options.models();
    // Images are offered for the provider; text-only models refuse them with a clear message.
    return [
      {
        id: PLUGIN_ENGINE_CHAT_PROVIDER,
        label: PLUGIN_ENGINE_CHAT_TEXT.provider,
        locality: 'local',
        imageInput: this.#options.nativeQwen?.attachImages !== undefined,
        models: models.map((model) => ({ ...model, efforts: [...model.efforts] })),
      },
    ];
  }

  async chats(): Promise<ChatMeta[]> {
    const runtime = await this.#runtimeFor();
    return (await runtime.chats.list()).map((chat) => this.#toChatMeta(chat));
  }

  async createChat(title: string): Promise<ChatMeta> {
    const runtime = await this.#runtimeFor();
    return this.#toChatMeta(await runtime.chats.create(title));
  }

  /** An Orchestrator chat continued with a local model, which may read all of it. Text only, and its project's id. */
  async importChat(title: string, imported: readonly HandOffMessage[], project?: string): Promise<ChatMeta> {
    const runtime = await this.#runtimeFor();
    const created = await runtime.chats.create(title);
    for (const { role, text } of imported) await runtime.chats.append(created.id, role, { text, project });
    return this.#toChatMeta((await runtime.chats.read(created.id))?.meta ?? created);
  }

  /** A new chat with this one's messages up to that reply, on the model it last used. */
  async branchChat(id: string, messageId: string): Promise<ChatMeta> {
    const runtime = await this.#runtimeFor();
    const branch = await runtime.chats.branch(id, messageId);
    const selected = this.#modelByChat.get(id);
    if (selected) this.#modelByChat.set(branch.id, selected);

    return this.#toChatMeta(branch);
  }

  async chat(id: string): Promise<ChatState> {
    const runtime = await this.#runtimeFor();
    const chat = await runtime.chats.read(id);
    if (!chat) throw new Error('Plugin engine chat not found');

    const selection = this.#selection(id);
    return {
      chat: this.#toChatMeta(chat.meta),
      messages: chat.messages.map((message) => ({
        id: message.id,
        role: message.role,
        ts: message.createdAt,
        parts: [{ type: 'text' as const, text: message.text }],
        ...(message.role === 'assistant' && selection ? { meta: selection } : {}),
      })),
      busy: this.#active.has(id),
      queue: [],
      lastSeq: this.#events.lastSequence(id),
      epoch: this.#events.epoch,
    };
  }

  readonly #prompts = new PromptReceipts();
  async prompt(id: string, turnId: string) {
    await this.#runtimeFor();
    const receipt = this.#prompts.get(id, turnId);
    if (!receipt) throw new Error('Prompt expired or unavailable.');

    return receipt;
  }

  async preview(id: string | null, input: SendInput) {
    const { nativeQwen, contextTokens } = this.#options;
    if (!nativeQwen?.preview || this.#privacyUpdating) throw new Error('Local preview unavailable.');

    const runtime = await this.#runtimeFor();
    const images = checkedQuestionImages(input, nativeQwen);
    const notes = await previewFollowedNotes(runtime, id, input);
    const project = searchedProject(input);
    const messages = await runtime.turnRunner.preview(id, {
      text: input.text,
      contextTokens,
      instructions: input.options?.instructions,
      ...notes,
    });
    const tools = toolSchemas(toolsForContext(await runtime.toolRunner.toolsFor('local'), contextTokens));
    const signal = new AbortController().signal;
    const detach = images.length ? nativeQwen.attachImages?.(signal, images) : undefined;

    try {
      const request = { model: input.model, messages, contextTokens, signal, tools };
      return await nativeQwen.preview({ ...request, ...omitUndefined({ project }) });
    } finally {
      detach?.();
    }
  }

  async send(id: string, input: SendInput): Promise<{ turnId: string; queued: boolean; queuePosition: number }> {
    if (!isEngineChatId(id)) throw new Error('invalid Plugin engine chat id');

    if (this.#privacyUpdating) {
      throw new Error('Wait for the privacy policy change to finish before starting a local reply.');
    }

    const images = checkedQuestionImages(input, this.#options.nativeQwen);
    if (this.#active.has(id)) throw new Error('Plugin engine beta runs one local turn per chat at a time');

    const runtime = await this.#runtimeFor();
    const model = (await this.#options.models()).find((candidate) => candidate.id === input.model);
    if (!model) throw new Error('The selected browser-local Hugging Face model is unavailable.');

    // Read before anything is saved, so a skill or a project that can't be used gives the message back.
    const notes = await followedNotes(runtime, input);
    const turnId = this.#options.createTurnId();
    if (!isEngineChatId(turnId)) throw new Error('Plugin engine turn id must be a UUID');

    const { text, effort } = input;
    this.#startTurn(runtime, {
      ...(input.options?.instructions ? { instructions: input.options.instructions } : {}),
      ...notes,
      chatId: id,
      turnId,
      text,
      model: model.id,
      effort,
      images,
      controller: new AbortController(),
    });
    return { turnId, queued: false, queuePosition: 0 };
  }

  #startTurn(runtime: PluginEngineNativeReadOnlyRuntime, turn: ActiveTurn): void {
    const { chatId, turnId, model, effort } = turn;
    const emit = (body: OrchestratorEventBody): void => this.#events.emit(chatId, turnId, body);
    this.#options.nativeQwen?.capture?.(turn.controller.signal, (view) => this.#prompts.save(chatId, turnId, view));
    this.#active.set(chatId, turn);
    this.#modelByChat.set(chatId, { model, effort });
    emit({ type: ORCHESTRATOR_EVENT.turnStart, data: { provider: PLUGIN_ENGINE_CHAT_PROVIDER, model, local: true } });
    const completion = runLocalTurn(turn, {
      runtime,
      nativeQwen: this.#options.nativeQwen,
      contextTokens: this.#options.contextTokens,
      emit,
      onDone: () => {
        // Do not erase a newer active turn if a caller opened a replacement
        // after this task finished its last event.
        if (this.#active.get(chatId) === turn) this.#active.delete(chatId);
      },
    });
    this.#completions.set(chatId, completion);
  }

  cancel(id: string): Promise<{ cancelled: boolean }> {
    const active = this.#active.get(id);
    if (active) active.controller.abort();

    const cancelledReview = this.#reviews.rejectAll(id, 'aborted');
    return Promise.resolve({ cancelled: active !== undefined || cancelledReview });
  }

  async deleteChat(id: string): Promise<{ deleted: boolean }> {
    const runtime = await this.#runtimeFor();
    this.#active.get(id)?.controller.abort();
    this.#reviews.rejectAll(id, 'aborted');
    // The reviewed turn owns the same chat lock as removal. Resolving an
    // in-flight card before awaiting it prevents a delete from stranding a
    // native turn at the review boundary.
    await this.#completions.get(id);
    this.#completions.delete(id);
    await runtime.removeChat(id);
    this.#modelByChat.delete(id);
    this.#prompts.forget(id);
    this.#events.forget(id);
    return { deleted: true };
  }

  /** Existing composer affordances remain harmlessly read-only in this beta. */
  settings(): Promise<Pick<SettingsState, 'autoApprove'>> {
    return Promise.resolve({ autoApprove: { ...NO_AUTO_APPROVE } });
  }

  shareState(): Promise<ShareState> {
    return Promise.resolve({ ask: false, unseen: 0, local: true });
  }

  share(): Promise<ShareState> {
    return Promise.resolve({ ask: false, unseen: 0, local: true });
  }

  saveChat(): Promise<{ messages: number }> {
    return Promise.resolve({ messages: 0 });
  }

  /** The existing Global prompt UI now reads plugin-owned durable state. */
  async instructions(): Promise<InstructionsState> {
    const runtime = await this.#runtimeFor();
    const [instructions, ruleOverride] = await Promise.all([runtime.instructions.read(), runtime.rules.read()]);
    return {
      text: instructions?.text ?? '',
      updatedAt: instructions?.updatedAt ?? null,
      maxChars: MAX_USER_INSTRUCTION_CHARS,
      builtIn: PLUGIN_ENGINE_NATIVE_READ_ONLY_BASE_SYSTEM_PROMPT,
      rules: ruleOverride?.text ?? PLUGIN_ENGINE_NATIVE_READ_ONLY_BASE_SYSTEM_PROMPT,
      rulesEdited: ruleOverride !== null,
      maxRules: MAX_SYSTEM_RULES_CHARS,
      memoryPage: null,
    };
  }

  async saveInstructions(text: string): Promise<InstructionsState> {
    const runtime = await this.#runtimeFor();
    this.#assertNoActiveTurns('instructions');
    await runtime.instructions.save(text);
    this.#discardRuntime();
    return this.instructions();
  }

  async saveRules(rules: string | null): Promise<InstructionsState> {
    const runtime = await this.#runtimeFor();
    this.#assertNoActiveTurns('rules');
    await runtime.rules.save(rules);
    this.#discardRuntime();
    return this.instructions();
  }

  /**
   * Runs a graph-policy write only while no local turn can retain an older
   * policy snapshot, then rebuilds before the next request. The callback is
   * intentionally storage-agnostic so the app keeps graph scoping at its
   * Logseq/FileStorage boundary.
   */
  async updatePrivacy<T>(write: () => Promise<T>): Promise<T> {
    if (this.#privacyUpdating) throw new Error('A privacy policy change is already in progress.');

    this.#assertNoActiveTurns('privacy rules');
    this.#privacyUpdating = true;

    try {
      const saved = await write();
      this.#discardRuntime();
      return saved;
    } finally {
      this.#privacyUpdating = false;
    }
  }

  /** Another graph is open: stops every reply, and the next one reads that graph with its own privacy rules. */
  graphChanged(): void {
    for (const chatId of [...this.#active.keys()]) void this.cancel(chatId);

    this.#discardRuntime();
  }

  subscribe(chatId: string, _after: number, subscriber: ChatSubscriber): () => void {
    return this.#events.subscribe(chatId, subscriber);
  }

  #toChatMeta({ id, title, createdAt, updatedAt, instructions, project }: EngineChatMeta): ChatMeta {
    return {
      ...{ id, title, createdAt, updatedAt },
      ...(project ? { project } : {}),
      ...(instructions ? { options: { instructions } } : {}),
      ...this.#selection(id),
    };
  }

  /** The model a chat last used, in the picker's terms. */
  #selection(chatId: string): { provider: string; model: string; effort: SendInput['effort'] } | undefined {
    const selected = this.#modelByChat.get(chatId);
    return selected && { provider: PLUGIN_ENGINE_CHAT_PROVIDER, ...selected };
  }

  #assertNoActiveTurns(subject: string): void {
    if (this.#active.size > 0) throw new Error(`Stop the active local reply before changing global ${subject}.`);
  }

  /** A rebuilt runtime picks up changed system text before the next model call. */
  #discardRuntime(): void {
    this.#prompts.clear();
    this.#runtime = null;
    this.#runtimePromise = null;
  }

  async #runtimeFor(): Promise<PluginEngineNativeReadOnlyRuntime> {
    if (this.#runtime) return this.#runtime;
    if (this.#runtimePromise) return this.#runtimePromise;

    const pending = this.#options.createRuntime(
      (chatId) => ({ append: (type, data, turnId) => this.#events.emit(chatId, turnId, eventBody(type, data)) }),
      this.#reviewHooks(),
    );
    this.#runtimePromise = pending;
    void pending.then(
      (runtime) => {
        if (this.#runtimePromise === pending) this.#runtime = runtime;
      },
      () => {
        if (this.#runtimePromise === pending) this.#runtimePromise = null;
      },
    );
    return pending;
  }

  #reviewHooks(): NativeReviewHooks {
    return {
      request: (chatId, turnId, request) => this.#reviews.request(chatId, turnId, request),
      resolved: (view, outcome, detail) => this.#reviews.resolved(view, outcome, detail),
      cancel: (chatId) => {
        void this.cancel(chatId);
      },
      notice: (chatId, turnId, message) =>
        this.#events.emit(chatId, turnId, { type: ORCHESTRATOR_EVENT.notice, data: { message } }),
      progress: (view, completed, total) =>
        this.#events.emit(view.chatId, view.turnId, {
          type: ORCHESTRATOR_EVENT.approvalProgress,
          data: { id: view.id, done: completed, total },
        }),
      endTurn: () => undefined,
    };
  }

  /** Implements the legacy ChangeCards decision endpoint for native cards. */
  decide(approvalId: string, decision: ApprovalUserDecision, { accepted }: CardAnswer = {}): Promise<{ ok: boolean }> {
    return Promise.resolve({ ok: this.#reviews.settle(approvalId, decision, accepted) });
  }
}

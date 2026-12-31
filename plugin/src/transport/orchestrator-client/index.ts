import type { SearchChoice } from '../../../../core/src/contracts/search-settings.ts';
import type { ModePrompt } from '../../../../core/src/contracts/mode-prompts.ts';
import type { SystemPromptId } from '../../../../core/src/contracts/system-prompts.ts';
import type { ContinueStatus } from '../../../../core/src/contracts/chat-records.ts';
import type { Effort } from '../../../../core/src/contracts/provider.ts';
import type { ClaudeGoal } from '../../../../core/src/contracts/chat-commands.ts';
import type { AppAccess, ChatHistoryAccess } from '../../../../core/src/contracts/orchestrator-settings.ts';
import type { MemoryCard, MemoryOptions } from '../../../../core/src/contracts/chat-memory.ts';
import type { CodexStatus, ClaudeStatus, ClaudeSource } from '../../../../core/src/contracts/orchestrator-api.ts';
import type {
  HelperOverview,
  HelperSettings,
  HelperWindowSettings,
} from '../../../../core/src/contracts/helper-app.ts';
import type { SkillSummary } from '../../../../core/src/contracts/skills.ts';
import type { PromptView } from '../../../../core/src/contracts/prompt-view.ts';
import { parsePanelState } from '../../../../core/src/contracts/panel-state.ts';
import type { PanelState, SharedPreferences } from '../../../../core/src/contracts/panel-state.ts';
import { PAIRING_PATH } from '../../../../core/src/contracts/orchestrator-pairing.ts';
import { isRecord } from '../../../../core/src/shared/guards.ts';
import type { WorkLimits } from '../../../../core/src/contracts/work-limits.ts';
import type {
  AutoApprove,
  OrchestratorAgentAction,
  OrchestratorAgentStatus,
  OrchestratorMicrophoneLauncherResult,
  OrchestratorMicrophoneLauncherStatus,
  ApiKeyStatus,
  ChatMeta,
  ChatState,
  CodexSource,
  InstructionsState,
  ProviderInfo,
  SettingsState,
  ShareState,
  Job,
} from '../../contracts/plugin-contracts';

import { ConnectedAppClient } from './connected-app-client.ts';
import { McpServerClient } from './mcp-server-client.ts';
import { readApprovalView } from '../../../../core/src/contracts/approval-view-reader.ts';
import { OrchestratorTransport } from './orchestrator-transport.ts';
import { ErrorLogClient } from './error-log-client.ts';
import { JobClient } from './job-client.ts';
import { JournalSummaryClient } from './journal-summary-client.ts';
import { PinClient } from './pin-client.ts';
import { ProjectClient } from './project-client.ts';
import { ChatEventStream } from './chat-event-stream.ts';
import { checkedJobs, checkedList } from './response-checks.ts';
import { GraphClient } from './graph-client.ts';
import { parseOrchestratorEvent } from '../../../../core/src/contracts/orchestrator-event-parser.ts';
import type { ApprovalUserDecision } from '../../../../core/src/contracts/approval.ts';
import type { OrchestratorClientOptions, CardAnswer, ChatSubscriber, ConnState, SendInput } from './types';
import { COMPACT_TIMEOUT_MS } from './orchestrator-client-constants.ts';

export type { CardAnswer, ChatSubscriber, ConnState, HttpResult, ProxyRequest, SendInput } from './types';
import { OrchestratorError } from './orchestrator-error.ts';
export { OrchestratorError };

/** The local orchestrator's routes, as the panel uses them. `OrchestratorTransport` carries the requests. */
export class OrchestratorClient {
  readonly projects: ProjectClient = new ProjectClient((request) => this.#transport.request(request));
  readonly errorLog: ErrorLogClient = new ErrorLogClient((request) => this.#transport.request(request));
  readonly jobs: JobClient = new JobClient((request) => this.#transport.request(request));
  readonly pins: PinClient = new PinClient((request) => this.#transport.request(request));
  readonly journalSummaries: JournalSummaryClient = new JournalSummaryClient((request) =>
    this.#transport.request(request),
  );
  readonly connectedApps: ConnectedAppClient = new ConnectedAppClient((request) => this.#transport.request(request));
  readonly mcpServers: McpServerClient = new McpServerClient((request) => this.#transport.request(request));
  readonly #transport: OrchestratorTransport;
  readonly #prepareSave: OrchestratorClientOptions['prepareSave'];
  readonly #prepareSend: OrchestratorClientOptions['prepareSend'];

  constructor(options: OrchestratorClientOptions) {
    this.#transport = new OrchestratorTransport(options);
    this.#prepareSend = options.prepareSend;
    this.#prepareSave = options.prepareSave;
  }

  async modePrompt(key: ModePrompt): Promise<string> {
    return (await this.#call<{ text: string }>('GET', `/v1/mode-prompts/${key}`)).text;
  }

  async saveModePrompt(key: ModePrompt, text: string): Promise<void> {
    await this.#call('POST', `/v1/mode-prompts/${key}`, { text });
  }

  get mode(): ConnState['mode'] {
    return this.#transport.mode;
  }

  set mode(mode: ConnState['mode']) {
    this.#transport.mode = mode;
  }

  #call<T>(method: string, path: string, body?: unknown): Promise<T> {
    return this.#transport.request<T>({ method, path, body });
  }

  health(timeoutMs?: number): Promise<{ ok: boolean; version?: string; epoch?: string; scope?: string }> {
    return this.#transport.request({ method: 'GET', path: '/v1/health', timeoutMs });
  }

  /** The panel's token for the one-time secret whose hash it left beside the Orchestrator. Needs no token itself. */
  async pair(secret: string, timeoutMs: number): Promise<string | null> {
    const body = { secret };
    const reply = await this.#transport.request<unknown>({ method: 'POST', path: PAIRING_PATH, body, timeoutMs });
    return isRecord(reply) && typeof reply.token === 'string' && reply.token !== '' ? reply.token : null;
  }

  async providers(): Promise<ProviderInfo[]> {
    return (await this.#call<{ providers: ProviderInfo[] }>('GET', '/v1/providers')).providers;
  }

  continuous() {
    return this.#call<ContinueStatus[]>('GET', '/v1/continuous');
  }

  async chats(): Promise<ChatMeta[]> {
    return (await this.#call<{ chats: ChatMeta[] }>('GET', '/v1/chats')).chats;
  }

  /** The user's skills; null when the graph has no page for them. */
  async skills(): Promise<SkillSummary[] | null> {
    return (await this.#call<{ skills: SkillSummary[] | null }>('GET', '/v1/skills')).skills;
  }

  prepareFilter(provider: string, search: SearchChoice) {
    return this.#call('POST', '/v1/prepare-filter', { provider, search });
  }

  async createChat(title: string): Promise<ChatMeta> {
    return (await this.#call<{ chat: ChatMeta }>('POST', '/v1/chats', { title })).chat;
  }

  /** A browser-local chat continued here. The Orchestrator keeps its messages local until you share them. */
  async importChat(
    title: string,
    imported: readonly { role: 'user' | 'assistant'; text: string }[],
    project?: string,
  ): Promise<ChatMeta> {
    return (await this.#call<{ chat: ChatMeta }>('POST', '/v1/chats', { title, imported, project })).chat;
  }

  /** The Orchestrator copies the messages itself, with the labels of who each was for. */
  async branchChat(id: string, messageId: string): Promise<ChatMeta> {
    const path = `/v1/chats/${encodeURIComponent(id)}/branch`;
    return (await this.#call<{ chat: ChatMeta }>('POST', path, { messageId })).chat;
  }

  /** A chat with its stored activity and open cards checked like live events; a malformed one is left out. */
  async chat(id: string): Promise<ChatState> {
    const state = await this.#call<ChatState>('GET', `/v1/chats/${encodeURIComponent(id)}`);
    return {
      ...state,
      ...(state.activity ? { activity: checkedList(state.activity, parseOrchestratorEvent) } : {}),
      ...(state.approvals ? { approvals: checkedList(state.approvals, readApprovalView) } : {}),
    };
  }

  async preview(id: string | null, input: SendInput): Promise<PromptView> {
    const prepared = this.#prepareSend ? await this.#prepareSend(input) : input;
    return this.#call('POST', id ? `/v1/chats/${encodeURIComponent(id)}/preview` : '/v1/preview', prepared);
  }

  prompt(id: string, turnId: string): Promise<PromptView> {
    return this.#call('GET', `/v1/chats/${encodeURIComponent(id)}/prompt?turn=${encodeURIComponent(turnId)}`);
  }

  async send(id: string, input: SendInput): Promise<{ turnId: string; queued: boolean; queuePosition: number }> {
    const prepared = this.#prepareSend ? await this.#prepareSend(input) : input;
    return this.#call('POST', `/v1/chats/${encodeURIComponent(id)}/messages`, prepared);
  }

  decide(approvalId: string, decision: ApprovalUserDecision, answer: CardAnswer = {}): Promise<{ ok: boolean }> {
    return this.#call('POST', `/v1/approvals/${encodeURIComponent(approvalId)}`, {
      decision,
      ...(answer.note ? { note: answer.note } : {}),
      ...(answer.accepted ? { accepted: answer.accepted } : {}),
    });
  }

  /** Takes back a change the Orchestrator made without asking (a memory, on its "Remembered" line). */
  undoChange(approvalId: string): Promise<{ ok: boolean }> {
    return this.#call('POST', `/v1/approvals/${encodeURIComponent(approvalId)}/undo`, {});
  }

  instructions(): Promise<InstructionsState> {
    return this.#call('GET', '/v1/instructions');
  }

  saveInstructions(text: string): Promise<InstructionsState> {
    return this.#call('POST', '/v1/instructions', { text });
  }

  /** Null goes back to the rules that came with the orchestrator. `systemPrompt` is the one they are for. */
  saveRules(rules: string | null, systemPrompt?: SystemPromptId): Promise<InstructionsState> {
    return this.#call('POST', '/v1/instructions', { rules, systemPrompt });
  }

  saveSystemPrompt(systemPrompt: SystemPromptId): Promise<SettingsState> {
    return this.#call('POST', '/v1/settings', { systemPrompt });
  }

  readonly #graph = new GraphClient((request) => this.#transport.request(request));
  readonly pageContext = this.#graph.pageContext.bind(this.#graph);
  readonly publishPages = this.#graph.publishPages.bind(this.#graph);
  readonly selectGraph = this.#graph.selectGraph.bind(this.#graph);
  readonly completeNoteSearch = this.#graph.completeNoteSearch.bind(this.#graph);
  readonly syncPrivacy = this.#graph.syncPrivacy.bind(this.#graph);

  settings(): Promise<SettingsState> {
    return this.#call('GET', '/v1/settings');
  }

  /** Which Orchestrator model answers @ai notes; null turns the Orchestrator's @ai off. */
  saveWorker(
    worker: { provider: string; model: string; effort?: Effort; fast?: boolean } | null,
  ): Promise<SettingsState> {
    return this.#call('POST', '/v1/settings', { worker });
  }

  /**
   * Blocks that mention @ai, by id only: the Orchestrator reads them itself through its privacy filter.
   * `found` is what the panel's note index found for each, also block refs only.
   */
  graphEvents(
    uuids: readonly string[],
    found?: Record<string, { uuid: string; ordinal: number }[]>,
  ): Promise<{ ok: boolean }> {
    return this.#call('POST', '/v1/graph-events', {
      uuids: [...uuids],
      ...(found && Object.keys(found).length > 0 ? { found } : {}),
    });
  }

  saveWorkerAuto(workerAuto: AutoApprove): Promise<SettingsState> {
    return this.#call('POST', '/v1/settings', { workerAuto });
  }

  checkAiEdits(aiEdits: string[]): Promise<{ ok: boolean }> {
    return this.#call('POST', '/v1/graph-events', { aiEdits, uuids: [] });
  }

  /** Web search for @ai answers from Orchestrator models that can search (Claude, Codex). */
  saveWorkerWeb(on: boolean): Promise<SettingsState> {
    return this.#call('POST', '/v1/settings', { workerWeb: on });
  }

  /** Claude summarizes the chat's earlier part in its own session. Can take a minute on a long chat. */
  async compact(chatId: string, provider: string, model: string): Promise<{ preTokens?: number; postTokens?: number }> {
    const { compacted } = await this.#transport.request<{ compacted: { preTokens?: number; postTokens?: number } }>({
      method: 'POST',
      path: `/v1/chats/${encodeURIComponent(chatId)}/compact`,
      body: { provider, model },
      timeoutMs: COMPACT_TIMEOUT_MS,
    });
    return compacted;
  }

  /** The API providers and whether each has a key saved. Never a key itself. */
  async apiKeys(): Promise<ApiKeyStatus[]> {
    return (await this.#call<{ keys: ApiKeyStatus[] }>('GET', '/v1/keys')).keys;
  }

  /** The Orchestrator puts the key in the system's password store; the panel keeps no copy. */
  async saveApiKey(provider: string, key: string): Promise<ApiKeyStatus[]> {
    return (await this.#call<{ keys: ApiKeyStatus[] }>('POST', '/v1/keys', { provider, key })).keys;
  }

  async removeApiKey(provider: string): Promise<ApiKeyStatus[]> {
    return (await this.#call<{ keys: ApiKeyStatus[] }>('POST', '/v1/keys', { provider, remove: true })).keys;
  }

  saveAiTagEnabled(on: boolean): Promise<SettingsState> {
    return this.#call('POST', '/v1/settings', { aiTagEnabled: on });
  }

  saveAiTagName(name: string): Promise<SettingsState> {
    return this.#call('POST', '/v1/settings', { aiTagName: name });
  }

  saveChatMemory(chatMemory: MemoryOptions): Promise<SettingsState> {
    return this.#call('POST', '/v1/settings', { chatMemory });
  }

  saveChatHistory(chatHistory: ChatHistoryAccess): Promise<SettingsState> {
    return this.#call('POST', '/v1/settings', { chatHistory });
  }

  async memorySuggestions() {
    return (await this.#call<{ cards: MemoryCard[] }>('GET', '/v1/memory-suggestions')).cards;
  }
  decideMemory(id: string, decision: 'apply' | 'deny') {
    return this.#call('POST', `/v1/memory-suggestions/${encodeURIComponent(id)}`, { decision });
  }
  saveClaudeGoal(claudeGoal: ClaudeGoal): Promise<SettingsState> {
    return this.#call('POST', '/v1/settings', { claudeGoal });
  }

  saveMemoryAuto(on: boolean): Promise<SettingsState> {
    return this.#call('POST', '/v1/settings', { memoryAuto: on });
  }

  /** The Orchestrator gives connected apps nothing until it knows this. */
  saveAcceptedTerms(acceptedTerms: string): Promise<SettingsState> {
    return this.#call('POST', '/v1/settings', { acceptedTerms });
  }

  saveAppAccess(appAccess: AppAccess): Promise<SettingsState> {
    return this.#call('POST', '/v1/settings', { appAccess });
  }

  saveWorkLimits(workLimits: WorkLimits): Promise<unknown> {
    return this.#call('POST', '/v1/settings', { workLimits });
  }

  /** Words of the AI Memory page the Orchestrator sends with each message; 0 sends none. */
  saveMemoryWords(words: number): Promise<SettingsState> {
    return this.#call('POST', '/v1/settings', { memoryWords: words });
  }

  codexStatus(): Promise<CodexStatus> {
    return this.#call('GET', '/v1/codex-status');
  }

  claudeStatus(): Promise<ClaudeStatus> {
    return this.#call('GET', '/v1/claude-status');
  }

  saveClaudeSource(source: ClaudeSource): Promise<SettingsState> {
    return this.#call('POST', '/v1/settings', { claudeSource: source });
  }

  /** Which Codex the Orchestrator runs: the ChatGPT extension's copy or the standalone CLI. */
  saveCodexSource(source: CodexSource): Promise<SettingsState> {
    return this.#call('POST', '/v1/settings', { codexSource: source });
  }

  /** Reads what starts the Orchestrator at login; no commands or paths are exposed to the panel. */
  agentStatus(): Promise<OrchestratorAgentStatus> {
    return this.#call<{ agent: OrchestratorAgentStatus }>('GET', '/v1/agent').then((result) => result.agent);
  }

  /** The Orchestrator accepts only these fixed actions, and the ones that change its start at login only confirmed. */
  agentAction(action: 'stop' | 'install' | 'restart' | 'uninstall', confirm = false): Promise<OrchestratorAgentAction> {
    return this.#call<{ agent: OrchestratorAgentAction }>('POST', '/v1/agent', {
      action,
      ...(action === 'restart' ? {} : { confirm }),
    }).then((result) => result.agent);
  }

  /** Whether this Orchestrator can build the macOS "Logseq + Mic" launcher (an older Orchestrator answers 404). */
  /** The Logseq AI helper app: installed or not, running or not, and its settings. */
  helperStatus(): Promise<HelperOverview> {
    return this.#call<{ helper: HelperOverview }>('GET', '/v1/helper').then((result) => result.helper);
  }

  /** Downloads and builds, or removes, the helper app: only from the visible settings button, after asking. */
  helperAction(action: 'install' | 'remove'): Promise<HelperOverview> {
    return this.#call<{ helper: HelperOverview }>('POST', '/v1/helper', { action, confirm: true }).then(
      (result) => result.helper,
    );
  }

  /** Shows or hides the helper's chat window, starting the app when it is not running. */
  toggleHelper(): Promise<'sent' | 'launched'> {
    return this.#call<{ result: 'sent' | 'launched' }>('POST', '/v1/helper/toggle', {}).then((result) => result.result);
  }

  /** The tabs and chat preferences shared by the panel in Logseq and the one in the Logseq AI app. */
  panelState(): Promise<PanelState> {
    return this.#call<unknown>('GET', '/v1/panel-state').then(parsePanelState);
  }

  /** `preferences` only from the plugin: the Orchestrator refuses them from the app. */
  savePanelState(change: { layout?: string; preferences?: SharedPreferences }): Promise<PanelState> {
    return this.#call<unknown>('POST', '/v1/panel-state', change).then(parsePanelState);
  }

  /** The Logseq AI app's own window menu (its token only): always on top and idle opacity. */
  helperWindowSettings(): Promise<HelperSettings> {
    return this.#call<{ settings: HelperSettings }>('GET', '/v1/helper/window').then((result) => result.settings);
  }

  saveHelperWindowSettings(change: Partial<HelperWindowSettings>): Promise<HelperSettings> {
    return this.#call<{ settings: HelperSettings }>('POST', '/v1/helper/window', change).then(
      (result) => result.settings,
    );
  }

  saveHelperSettings(settings: HelperSettings): Promise<HelperSettings> {
    return this.#call<{ settings: HelperSettings }>('POST', '/v1/helper/settings', { settings }).then(
      (result) => result.settings,
    );
  }

  /** A new token for the helper; the old one stops working at once. */
  renewHelperToken(): Promise<void> {
    return this.#call<unknown>('POST', '/v1/helper/renew-token', {}).then(() => undefined);
  }

  microphoneLauncherStatus(): Promise<OrchestratorMicrophoneLauncherStatus> {
    return this.#call<{ launcher: OrchestratorMicrophoneLauncherStatus }>('GET', '/v1/microphone-launcher').then(
      (result) => result.launcher,
    );
  }

  /** Builds "Logseq + Mic" and puts it in the Dock in Logseq's place: only from the visible dialog button. */
  setUpMicrophoneLauncher(): Promise<OrchestratorMicrophoneLauncherResult> {
    return this.#call<{ launcher: OrchestratorMicrophoneLauncherResult }>('POST', '/v1/microphone-launcher', {
      confirm: true,
    }).then((result) => result.launcher);
  }

  /** Confirms a reviewed SDK-only editor action back to the orchestrator. */
  completeEditorAction(id: string, ok: boolean, message?: string): Promise<{ ok: boolean }> {
    return this.#call('POST', `/v1/editor-actions/${encodeURIComponent(id)}`, { ok, ...(message ? { message } : {}) });
  }

  /** For good: the chat, its Claude sessions, its @ai request and its lines in the audit log. */
  deleteChat(id: string, removeArchive = true): Promise<{ deleted: boolean; savedPage?: string }> {
    return this.#call(
      'POST',
      `/v1/chats/${encodeURIComponent(id)}/${removeArchive ? 'delete' : 'delete-keep-archive'}`,
      {},
    );
  }

  shareState(id: string, provider: string): Promise<ShareState> {
    return this.#call('GET', `/v1/chats/${encodeURIComponent(id)}/share?provider=${encodeURIComponent(provider)}`);
  }

  share(id: string, provider: string, shareApproved: boolean): Promise<ShareState> {
    return this.#call('POST', `/v1/chats/${encodeURIComponent(id)}/share`, { provider, share: shareApproved });
  }

  /** Starts saving a chat to a page: a card asks first. Zero means nothing is new. */
  async saveChat(id: string, expectedGraph?: string): Promise<{ messages: number }> {
    const graph = await this.#prepareSave?.();
    if (expectedGraph && graph !== expectedGraph) throw new Error('Reopen the original graph to save this chat.');

    return this.#call('POST', `/v1/chats/${id}/save`, graph ? { graph } : {});
  }

  async inbox(): Promise<Job[]> {
    return checkedJobs((await this.#call<{ jobs: Job[] }>('GET', '/v1/inbox')).jobs);
  }

  async decideInbox(id: string, decision: 'apply' | 'reject' | 'run'): Promise<Job[]> {
    return checkedJobs((await this.#call<{ jobs: Job[] }>('POST', `/v1/inbox/${id}`, { decision })).jobs);
  }

  steer(id: string, turnId: string, text: string): Promise<{ ok: boolean }> {
    return this.#call('POST', `/v1/chats/${encodeURIComponent(id)}/steer`, { turnId, text });
  }

  cancel(id: string): Promise<{ cancelled: boolean }> {
    return this.#call('POST', `/v1/chats/${encodeURIComponent(id)}/cancel`, {});
  }

  /** Disables the API safety deadline only for the current turn named by the warning card. */
  continueWithoutTimeout(id: string, turnId: string): Promise<{ continued: boolean }> {
    return this.#call('POST', `/v1/chats/${encodeURIComponent(id)}/continue`, { turnId });
  }

  /** Follows a chat's events from `after`. Returns a function that stops it. */
  subscribe(chatId: string, after: number, subscriber: ChatSubscriber): () => void {
    const stream = new ChatEventStream(this.#transport, { chatId, after, subscriber });
    void stream.run();
    return () => stream.stop();
  }
}

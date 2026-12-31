/** Shapes shared with the orchestrator's HTTP API (see orchestrator/src/http/orchestrator-http-server.ts). */
import type { Effort as SharedEffort, ModelInfo as SharedModelInfo } from '../../../core/src/contracts/provider.ts';
import type { ApprovalView as SharedApprovalView } from '../../../core/src/contracts/approval.ts';
import type { OrchestratorEvent } from '../../../core/src/contracts/orchestrator-events.ts';
import type {
  ChatMeta as StoredChatMeta,
  ChatOptions,
  QueuedTurn,
  StoredMessage,
} from '../../../core/src/contracts/chat-records.ts';
import type {
  AppAccess,
  AutoApprove,
  ChatHistoryAccess,
  ModelChoice,
  SandboxChoice,
  AdvancedGraphTools,
} from '../../../core/src/contracts/orchestrator-settings.ts';
import type { CodexStatus } from '../../../core/src/contracts/orchestrator-api.ts';
import type { Job as StoredJob } from '../../../core/src/contracts/inbox-jobs.ts';
import type { SystemPromptId } from '../../../core/src/contracts/system-prompts.ts';
import type { Locality } from '../../../core/src/policy/privacy-policy.ts';
import type { SearchModes } from '../settings/search-modes/types.ts';

export type {
  ChatAttachment,
  ChatOptions,
  ContextItem,
  FileAttachment,
  ImageAttachment,
  PdfAttachment,
  ImageMediaType,
  MessagePart,
  QueuedTurn,
  StoredMessage,
} from '../../../core/src/contracts/chat-records.ts';
export type {
  AdvancedGraphTools,
  AutoApprove,
  ModelChoice,
  SandboxChoice,
} from '../../../core/src/contracts/orchestrator-settings.ts';
export type { ApiKeyStatus, CodexSource, CodexStatus } from '../../../core/src/contracts/orchestrator-api.ts';
export type { Locality } from '../../../core/src/policy/privacy-policy.ts';

/** The chat fields the panel reads; the Orchestrator's record also keeps its sessions and shares. */
export type ChatMeta = Pick<
  StoredChatMeta,
  'id' | 'title' | 'createdAt' | 'updatedAt' | 'provider' | 'model' | 'effort' | 'options' | 'saved' | 'project'
>;

export type {
  OrchestratorEvent,
  OrchestratorEventOf,
  RagSource,
} from '../../../core/src/contracts/orchestrator-events.ts';
export type {
  TraceCounts,
  TraceTokenUsage,
  TurnTrace,
  TurnTraceStep,
} from '../../../core/src/observability/turn-traces.ts';

export type Effort = SharedEffort;
/** Safe facts about the fixed local orchestrator launcher; it never exposes commands or paths. */
export type OrchestratorAgentStatus = {
  managed?: boolean;
  session?: boolean;
  busy?: boolean;
  supported: boolean;
  installed: boolean;
  loaded: boolean;
  state: string | null;
  pid: number | null;
  lastExit: string | null;
  orchestratorHealthy: boolean;
};
/** Result of a visible, fixed orchestrator-launcher action. */
export type OrchestratorAgentAction = { status: OrchestratorAgentStatus; scheduled: boolean; message: string };
/** Whether the Orchestrator can build the macOS "Logseq + Mic" launcher, and whether it exists. */
export type OrchestratorMicrophoneLauncherStatus = { supported: boolean; installed: boolean };
/** Where the launcher went in the Dock: Logseq's place, the end, already there, or untouched. */
export type OrchestratorMicrophoneLauncherResult = { dock: 'replaced' | 'added' | 'already' | 'skipped'; app: string };
/** Whether a reply's steps fold when the model moves on, or all stay open. */
export type ActivityDetail = 'summary' | 'detailed';
/** Panel commands that can be rebound in the plugin settings. */
export type KeyAction = 'microphone' | 'newChat' | 'prevTab' | 'nextTab' | 'closeTab';
/** Per-panel colours and typography, with separate overrides for Logseq light and dark themes. */
export type Appearance = {
  floatingFont?: string;
  floatingSize?: number;
  floatingLabelSize?: number;
  appSize?: number;
  appLabelSize?: number;
  fontFamily: string;
  fontSize: number;
  lightBackground: string;
  lightText: string;
  darkBackground: string;
  darkText: string;
};

export type ModelInfo = SharedModelInfo;
export type ProviderInfo = {
  executablePath?: string;
  resolvedExecutable?: string;
  catalogError?: string;
  id: string;
  label: string;
  locality: Locality;
  models: ModelInfo[];
  webSearch?: boolean;
  imageInput?: boolean;
  pdfInput?: boolean;
  consult?: boolean;
  /** Keeps a session it can compress (Claude or Codex). */ compact?: boolean;
};

/** Per-panel controls for the main route and Logseq's native right sidebar. */
export type ContextPreferences = {
  leftMetadata: boolean;
  leftText: boolean;
  rightMetadata: boolean;
  rightText: boolean;
  rightCollapsed: boolean;
};

/** A page Logseq currently renders in its native right sidebar. */
export type SidebarPage = { uuid: string; title: string; collapsed: boolean };

/** A write waiting for Apply/Reject (see the shared approval contract). */
export type ApprovalView = SharedApprovalView;

/** Who may read what matches (see orchestrator/src/policy/privacy-levels.ts). */
export type PrivacyLevel = 'local' | 'cloud' | 'none';
export type PrivacyLists = Record<PrivacyLevel, string[]>;

export type SettingsState = {
  /** `rules`: the Orchestrator's older single list; `syncedGraphs`: graphs whose lists came from the panel. */
  privacy?: {
    rules: PrivacyLists;
    fixed: number;
    writeGraphs: string[];
    syncedGraphs?: string[];
    acceptsStaticRules?: boolean;
  };
  sandbox?: SandboxChoice;
  graph: string | null;
  writable: boolean;
  autoApprove: AutoApprove;
  advancedGraphTools?: AdvancedGraphTools;
  /** The global banned-words list: words, phrases or /regex/, checked in everything any model is given. */
  bannedWords?: string[];
  /** Safety deadline for API-key provider turns only, in whole minutes. */
  apiTimeoutMinutes?: number;
  consult?: ModelChoice | null;
  worker?: (ModelChoice & { effort?: Effort; fast?: boolean }) | null;
  workerAuto?: AutoApprove;
  /** What connected apps may change without a card. Absent from older Orchestrators. */
  appAccess?: AppAccess;
  aiTagEnabled?: boolean;
  workerWeb?: boolean;
  /** Whether @ai and jobs may read the saved chats. Absent from older Orchestrators. */
  chatHistory?: ChatHistoryAccess;
  /** Words of the AI Memory page sent with each message; 0 sends none. Absent from older Orchestrators. */
  memoryWords?: number;
  /** Memories from what you typed are saved without a card. Absent from older Orchestrators. */
  memoryAuto?: boolean;
  /** The system prompt in use. Absent from older Orchestrators. */
  systemPrompt?: SystemPromptId;
  /** Which Codex the Orchestrator runs, and what it found. Absent from older Orchestrators. */
  codex?: CodexStatus;
};

/** The Inbox fields the panel reads. */
export type Job = Pick<
  StoredJob,
  'id' | 'block' | 'page' | 'text' | 'state' | 'chatId' | 'reply' | 'warnings' | 'card' | 'note'
>;

/** What a provider hasn't seen of a chat. `ask`: some of it is new since you last answered. */
export type ShareState = { ask: boolean; unseen: number; local: boolean };

/** Remembered between sessions. `chatId` is from before tabs; `layout` is the tabs and splits, as JSON. */
export type Prefs = {
  chatApprovalDefaults?: AutoApprove;
  provider: string;
  model: string;
  /** What a new chat starts at, when its model offers it. */
  effort?: Effort;
  allowInternetImages?: boolean;
  showTurnInspector?: boolean;
  activityDetail: ActivityDetail;
  /** On unless it was turned off. */
  showThinking?: boolean;
  showActions?: boolean;
  /** On unless it was turned off. */
  showTokenUsage?: boolean;
  /** Fold activity after a successful answer by default. */
  autoFoldActivity?: boolean;
  /** Replies start folded in the docked chat. */
  collapseFullActivity?: boolean;
  /** Replies start folded in the floating chat, the pop-out window and the app. On unless it was turned off. */
  collapseFloatingActivity?: boolean;
  appearance: Appearance;
  chatId?: string | null;
  /** Kept only to migrate the former single current-page toggle. */
  includePage?: boolean;
  context: ContextPreferences;
  options?: ChatOptions;
  /** The ways to search that a chat can start from. */
  searchModes?: SearchModes;
  layout?: string;
  numberedChatTabs?: boolean;
  chatTabModifier?: string;
  keys?: Partial<Record<KeyAction, string>>;
  inboxClosed?: boolean;
  /** When the user last had the list of jobs open. */
  jobsSeenAt?: number;
};

/** Your own instructions for the AI, kept by the orchestrator. `rules` are the built-in ones in force, which you can edit. */
export type InstructionsState = {
  text: string;
  updatedAt: number | null;
  maxChars: number;
  builtIn: string;
  /** Which of the Orchestrator's system prompts `rules` is. Absent for browser-local models and older Orchestrators. */
  systemPrompt?: SystemPromptId;
  rules: string;
  rulesEdited: boolean;
  maxRules: number;
  memoryPage?: string | null;
};

export type ApiTimeoutWarning = { turnId: string; elapsedMs: number; remainingMs: number; timeoutMs: number };

export type ChatState = {
  chat: ChatMeta;
  messages: StoredMessage[];
  /** Durable tool/change receipt for prior turns. Response prose remains in messages. */
  activity?: OrchestratorEvent[];
  busy: boolean;
  queue: QueuedTurn[];
  lastSeq: number;
  epoch: string;
  /** What the running reply had said by `lastSeq`. Its events after that bring the rest. */
  replyText?: string;
  replyPreview?: string;
  approvals?: ApprovalView[];
  /** A late-opening panel needs this because it may have missed the warning event. */
  timeoutWarning?: ApiTimeoutWarning;
};

/** `openUuid` is the block above a nested one, and the block itself at the top of its page. */
export type CitedBlockPlace = {
  openUuid: string;
  label: string;
  /** Where Logseq serves the file from, when the block is a picture. */
  pictureUrl?: string;
};

/** What the main view shows. `isJournal`: it is the page of one day. */
export type OpenPage = { uuid: string; title: string; kind: 'page' | 'block'; isJournal?: boolean };

/** What the panel needs from Logseq (real implementation in app/logseq-editor-port.ts, a fake in tests). */
export type EditorPort = {
  openPage: (title: string) => void;
  /** Opens a block or page. `selectedUuid` is a block inside it to scroll to and select. */
  openBlock: (uuid: string, selectedUuid?: string) => void;
  /** What a cited block says and where to open it. Null when it is gone. Only Logseq's own panel can look it up. */
  citedBlock?: (uuid: string) => Promise<CitedBlockPlace | null>;
  /** Opens the user's page "AI Goals", made on this click when there is none. Absent outside Logseq. */
  openGoals?: () => Promise<void>;
  /** SDK-only operation used after an orchestrator-side reviewed rename card. */
  renamePage: (oldTitle: string, newTitle: string, expectedPageUuid: string) => Promise<void>;
  openExternal: (url: string) => void;
  /** Logseq's settings page for this plugin. */
  openPluginSettings: () => void;
  /** What the main view shows: a page, or a block you zoomed into. */
  currentPage: () => Promise<OpenPage | null>;
  /** Pages currently open in Logseq's native right sidebar. */
  rightSidebarPages: () => Promise<SidebarPage[]>;
};

export type PanelSide = 'right' | 'left' | 'top' | 'bottom';

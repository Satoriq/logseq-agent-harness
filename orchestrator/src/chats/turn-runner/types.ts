import type { BackgroundQuestions } from '../../providers/background-questions.ts';
import type { ContinueStatus } from '../../../../core/src/contracts/chat-records.ts';
import type { ChatCommand, ClaudeGoal } from '../../../../core/src/contracts/chat-commands.ts';
import type { ChatMemory } from '../../memory/chat-memory/index.ts';
import type { ToolApprovalPort } from '../../../../core/src/tools/tool-runner.ts';
import type { WorkLimits } from '../../../../core/src/contracts/work-limits.ts';
import type { ContentReview } from '../../approvals/content-review/index.ts';
import type { AuditLog } from '../../observability/audit-log/index.ts';
import type { ChatAttachment, ChatOptions, ChatStore, ContextItem, StoredMessage } from '../chat-store/index.ts';
import type { Effort, Provider, TurnMode } from '../../providers/provider-types.ts';
import type { ContinueMode, SavedContinue, UnattendedMode } from '../../../../core/src/contracts/chat-records.ts';
import type { ProjectChoice } from '../../../../core/src/contracts/projects.ts';
import type { ChatProjects } from './chat-project.ts';
import type { SkillReader } from './picked-skills.ts';
import type { ReadLimits } from './read-limits.ts';
import type { NoteSources } from '../../rag/note-sources.ts';
import type { EventLog } from '../chat-event-log/index.ts';
import type { TraceLog, TurnTraceRecorder } from '../../observability/turn-traces/index.ts';

export type StartTurnInput = {
  text: string;
  /** Files and images deliberately attached to this user message. */
  attachments?: ChatAttachment[];
  providerId: string;
  model?: string;
  effort: Effort;
  /** UUIDs of the current page / selected blocks. Only ids: the orchestrator reads content itself. */
  contextUuids: string[];
  /** Requested metadata/text view for panel context. Older clients send only contextUuids. */
  contextItems?: ContextItem[];
  /**
   * Notes the panel's browser index found for this message (block UUID and
   * matched fragment). The Orchestrator keeps no index: it re-renders these through
   * the model's privacy view and the banned-words review.
   */
  retrieved?: { uuid: string; ordinal: number }[];
  /** UUIDs of the skills the user picked for this message. The Orchestrator reads their text itself. */
  skills?: string[];
  /** The chat's project from this message on. Left out, the message goes without one and the chat keeps its own. */
  project?: ProjectChoice;
  /** Web search on for this message. Refused for providers that can't search. */
  web?: boolean;
  /** This model of the same provider plans the message first, as an agent of its own. */
  planner?: string;
  continueMode?: ContinueMode;
  mode?: UnattendedMode;
  options?: ChatOptions;
  /** What to show for this message, when its text is a prompt built for the model. */
  display?: string;
};

export type ApiWatchdog = {
  startedAt: number;
  deadlineAt: number;
  warningTimer: ReturnType<typeof setTimeout>;
  deadlineTimer: ReturnType<typeof setTimeout>;
  warned: boolean;
  continued: boolean;
  timedOut: boolean;
};

export type ActiveTurn = {
  report?: (status: Omit<ContinueStatus, 'id' | 'title'>) => void;
  readLimits?: ReadLimits;
  turnId: string;
  controller: AbortController;
  startedAt: number;
  done?: Promise<void>;
};
/** What changes in a turn when the other CLI provider does a part of it. */
export type OtherTurnModel = Pick<RunningTurn, 'provider' | 'modelId' | 'contextWindowTokens' | 'effort' | 'web'>;
export type PreparedTurn = {
  continuation?: {
    input: StartTurnInput;
    backup?: OtherTurnModel;
    /** Checks the answers in place of the model that wrote them. */
    checker?: OtherTurnModel;
    /** Where the run was when the Orchestrator stopped. */
    saved?: SavedContinue;
  };
  command?: ChatCommand;
  claudeGoal?: ClaudeGoal;
  goalPrompt?: string;
  continuePrompt?: string;
  limits: WorkLimits;
  contextWindowTokens?: number;
  provider: Provider;
  modelId: string;
  web: boolean;
  /** The chat's search settings send the search agent first. */
  kraken: boolean;
  planner?: string;
  options: ChatOptions;
};
/** Everything one reply needs while it runs. */
export type RunningTurn = PreparedTurn & {
  graph?: string;
  chatId: string;
  turnId: string;
  effort: Effort;
  mode: TurnMode | undefined;
  active: ActiveTurn;
  events: EventLog;
  trace: TurnTraceRecorder;
};
export type QueuedDone = { resolve: () => void; done: Promise<void> };

export type StartedTurn = {
  turnId: string;
  done: Promise<void>;
  /** False when the request began straight away. */
  queued: boolean;
  /** One-based place after the active reply. Zero means it began straight away. */
  queuePosition: number;
};

export type TurnRunnerOptions = {
  searchReviewer?: BackgroundQuestions;
  currentGraph?: () => string | null;
  chatMemory?: ChatMemory;
  reviewMemory?: (turn: RunningTurn, messages: StoredMessage[]) => Promise<string>;
  approvals?: ToolApprovalPort;
  store: ChatStore;
  providers: Provider[];
  audit: AuditLog;
  epoch: string;
  onSettled?: (chatId: string) => void;
  /** The chat is deleted: what else was kept from it goes too. */
  onDeleted?: (chatId: string) => Promise<void>;
  runDir?: string;
  /** Reads the configurable safety limit for paid API-key provider turns. */
  limits?: () => Promise<WorkLimits>;
  modePrompt?: (key: 'goal' | 'continue' | 'filter') => Promise<string>;
  claudeGoal?: () => Promise<ClaudeGoal | undefined>;
  apiTimeoutMs?: () => Promise<number>;
  /** The first delay of Continue after an outage or a stall. Tests make it short. */
  continueRetryMs?: number;
  /** Renders the notes the panel found, before a provider receives the latest message. */
  notes?: Pick<NoteSources, 'render'>;
  /** Reads the skills the user picked, as the model that answers may see them. */
  skills?: SkillReader;
  /** Reads the project of a chat, as the model that answers may see it. */
  /** Whether the user lets this kind of turn read the saved chats; undefined where there is no switch. */
  readsChats?: (mode: TurnMode | undefined) => Promise<boolean | undefined>;
  projects?: Pick<ChatProjects, 'load' | 'forget' | 'access'>;
  /** The global banned-words check on found notes, picked skills and the project. */
  review?: ContentReview;
  /** Content-free timing and usage receipts kept outside the chat transcript. */
  traces?: TraceLog;
};

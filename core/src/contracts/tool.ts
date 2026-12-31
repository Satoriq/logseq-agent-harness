import type { ProjectMembers } from '../projects/project-members.ts';
import type { SearchScope } from '../tools/search-scope.ts';
import type {
  ApprovalProgressPort,
  ApprovalRequest,
  ApprovalResolvedPort,
  ApprovalResponse,
  ApprovalUndoablePort,
} from './approval.ts';
import type { Locality } from '../policy/privacy-policy.ts';
import type { FoundLimits } from './search-settings.ts';
import type { OrchestratorEventEmitter } from './orchestrator-events.ts';

/** The project a request is about. */
export type ProjectAccess = {
  uuid: string;
  /** True for a connection that may not leave its project. A chat only searches inside it, and can open other notes. */
  isLimit: boolean;
  members: () => Promise<ProjectMembers>;
  /** The saved chats of the project and its sub-projects, by the block each starts with. */
  chats?: () => Promise<ReadonlySet<string>>;
};

/** Per-turn override for which reviewed graph changes may skip a card. */
export type ToolAutoApprove = { writes: boolean; edits: boolean; deletes: boolean };

/**
 * A run with fewer tools than a chat reply: `worker` answers an @ai note, `kraken` follows links for
 * another agent and can only read, and so does `plan` for the model that does the work. A job runs at its own time: `job` may propose changes, `report` only reads.
 */
export type ToolTurnMode = 'worker' | 'kraken' | 'plan' | 'plan-only' | 'job' | 'report';

/** Provider-neutral tool definition. */
export type ToolKind = 'read' | 'write' | 'editor';

/** A local image accompanying a read result over MCP. Data is base64 without a data URL prefix. */
export type ToolImage = { data: string; mimeType: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp' };

/** A tool-specific approval request already bound to the caller's chat and turn. */
export type ToolApproveFn = (request: ApprovalRequest) => Promise<ApprovalResponse>;

export type SearchReview = (input: {
  query: string;
  sources: readonly { text: string; uuids: string[] }[];
  locality: Locality;
  check: () => void;
  signal?: AbortSignal | undefined;
}) => Promise<ReadonlySet<number> | undefined>;

export type ToolContext = {
  reviewSearch?: SearchReview | undefined;
  requireMemoryApproval?: boolean;
  searchScope?: SearchScope | undefined;
  project?: ProjectAccess | undefined;
  /** The project of the chat or connection, also when its searches go further. */
  homeProject?: string | undefined;
  toolChars?: number;
  /** How much one search may bring, when the chat has settings of its own. */
  searchLimits?: FoundLimits | undefined;
  /** Who will see the result. Cloud hides #private / local-only material. */
  locality: Locality;
  signal?: AbortSignal;
  chatId?: string;
  turnId?: string;
  /** Connected app identity, if this request did not originate in a panel chat. */
  client?: string;
  /** The user's own chat in the panel, or Kraken or a planner that works on a message of it. */
  isPanelChat?: boolean;
  /** A connected app that may read what a cloud model in the panel reads, memory and saved chats included. */
  readsLikeChat?: boolean;
  /** For an app that is tied to a project: the only saved chats it finds, by the block each starts with. */
  ownChats?: () => Promise<ReadonlySet<string>>;
  /** The user's switch for @ai, jobs or browser-local models. Without it the rules of the caller's kind count. */
  readsChats?: boolean | undefined;
  /** Per-turn auto-approve choices in place of persisted runtime settings. */
  auto?: ToolAutoApprove;
  /** Shows an approval card and waits. Write tools must refuse without it. */
  approve?: ToolApproveFn;
  /** Records how an approval ended. */
  resolved?: ApprovalResolvedPort;
  /** Says that an applied change can be taken back. */
  undoable?: ApprovalUndoablePort;
  /** Records reviewed batch progress. */
  progress?: ApprovalProgressPort;
  /** Requests a UI-only event. Never available to an external connected app. */
  emit?: OrchestratorEventEmitter;
  /** The caller accepts structured image content alongside text. */
  imageOutput?: boolean;
};

export type ToolOutput = {
  /** What a model may see after the runner's review boundary. */
  text: string;
  /** UUIDs whose visible content appears in text, for a content-free audit receipt. */
  sentUuids: string[];
  /** Count of hidden items, never exposed to a model by the tool itself. */
  hiddenCount: number;
  images?: readonly ToolImage[];
  /** The user's own instructions for the project that was opened. They are followed, so they stay outside the notes. */
  guide?: string;
};

export type ToolDef = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  kind: ToolKind;
  /** Do not offer this tool to a non-interactive worker turn. */
  chatOnly?: boolean;
  /**
   * Offer this chat-only tool to connected apps too. It reaches Logseq through the
   * Connected apps channel, which the plugin follows while Logseq runs.
   */
  apps?: boolean;
  /** Only for connected apps. A panel chat has its own tools for this. */
  appsOnly?: boolean;
  /** Its result holds text from outside, so the banned-words review covers it like a read. */
  reviewsOutput?: boolean;
  /** Runtime feature switch. Disabled tools must not enter a model's tool list. */
  isEnabled?: (locality: Locality, mode?: ToolTurnMode) => boolean | Promise<boolean>;
  /** Short content-free activity label. */
  label: (args: Record<string, unknown>) => string;
  run: (args: Record<string, unknown>, context: ToolContext) => Promise<ToolOutput>;
};

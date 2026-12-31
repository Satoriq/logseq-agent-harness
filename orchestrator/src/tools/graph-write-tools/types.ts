import type { AiTagNames } from '../../../../core/src/contracts/ai-tag.ts';
import type { ApprovalRequest } from '../../approvals/approval-queue/index.ts';
import type { AutoApplyMode } from '../../configuration/orchestrator-configuration/index.ts';
import type { FileAttachment, ImageAttachment, PdfAttachment } from '../../../../core/src/contracts/chat-records.ts';
import type { AppAccess } from '../../../../core/src/contracts/orchestrator-settings.ts';
import type { AutoApprove } from '../../configuration/orchestrator-settings/index.ts';
import type { AuditLog } from '../../observability/audit-log/index.ts';
import type { GraphPort } from '../../../../core/src/contracts/graph-port.ts';
import type { GNode, PropertyInfo } from '../../../../core/src/graph/graph-entities.ts';
import type { Locality, Policy } from '../../policy/privacy-policy/index.ts';
import type { BatchOutcome, CliRequest, CliResult, GraphBatch } from '../logseq-cli/index.ts';
import type { ToolContext, ToolDef, ToolOutput } from '../tool-contracts/index.ts';
import type { LocalTool } from '../tool-runner/index.ts';
import type { ImportLedger } from './import-ledger.ts';
import type { InvestigationStore } from '../../investigations/investigation-store.ts';
import type { Investigations } from '../../investigations/investigations.ts';
import type { EditorActions } from '../editor-actions.ts';

export type WriteToolDeps = {
  run: (request: CliRequest) => Promise<CliResult>;
  /** Sends approved changes to Logseq as one guarded batch. Without it, each goes through the `logseq` command. */
  applyBatch?: (batch: GraphBatch) => Promise<BatchOutcome>;
  reader: GraphPort<GNode, PropertyInfo>;
  policy: Policy;
  ensureGraph: () => Promise<void>;
  graph: string | null;
  /** The data folder that the open graph is in; null is the default one. */
  graphRoot?: string | null;
  writeGraphs: readonly string[];
  linkConsent?: {
    allowed: (chatId: string, scope: string) => Promise<boolean>;
    remember: (chatId: string, scope: string) => Promise<void>;
  };
  /** Images that the user attached to a chat, oldest first. Enables save_image. */
  chatImages?: (chatId: string) => Promise<ImageAttachment[]>;
  /** Text files and PDFs that the user attached to a chat, oldest first. */
  chatFiles?: (chatId: string) => Promise<(FileAttachment | PdfAttachment)[]>;
  /** What was imported before. Enables import_to_project. */
  imports?: ImportLedger;
  /** How far each investigation is. Enables the tools for them. */
  investigations?: InvestigationStore;
  /** Whether the panel's own run is on this one now. */
  isInvestigating?: (uuid: string) => boolean;
  /** For the temporary blocks file (mode 0600), deleted when the approval is settled. */
  runDir: string;
  audit?: AuditLog;
  /** This graph's autoApply setting (default none). */
  autoApply?: AutoApplyMode;
  /** The panel's Auto-approve boxes for this graph. When saved, they replace autoApply. */
  autoApprove?: () => Promise<AutoApprove | null>;
  /** What connected apps may do without a card. The two settings above are for panel chats only. */
  appAccess?: () => Promise<AppAccess>;
  /** Something was written, so what was read about projects may be old. */
  onApplied?: () => void;
  /** What the AI created in each chat (for autoApply "own"). */
  own?: OwnBlocks;
  /** The user's task that a job is doing now, by the id of its chat. The subtasks are that chat's to update. */
  jobTasks?: Map<string, string>;
  /** The tag for AI-written blocks, under the name the user gave it. Absent = "ai". */
  aiTag?: {
    names: () => Promise<AiTagNames>;
    /** A graph got the tag under this name. */
    used: (name: string) => Promise<void>;
  };
  aiTagEnabled?: () => Promise<boolean>;
  /** The AI's memory page: enables remember / forget. */
  memory?: {
    title: string;
    /** After a memory was saved, changed or forgotten. */
    onChange?: () => void;
    /** Whether a memory from this reply may skip its card. Absent = always ask. */
    savesSilently?: (reply: Pick<ToolContext, 'chatId' | 'turnId'>) => Promise<boolean>;
  };
  /** Approved page rename requests are executed by the Logseq plugin, not by a guessed CLI flag. */
  editorActions?: EditorActions;
};

export type OwnBlocks = {
  list: (chatId: string) => Promise<Set<string>>;
  add: (chatId: string, uuids: string[]) => Promise<void>;
};

export type SaveChatInput = {
  /** A title for a new page. */
  title: string;
  /** The page an earlier save used, if it's still there. */
  existing: string | null;
  /** One block each. */
  messages: string[];
  /** Part of it was with a local model, so the page is kept from cloud models. */
  keepLocal: boolean;
  /** How far it got, also after an Abort or a failure. */
  saved: (page: string, count: number) => Promise<void>;
};

/** An @ai answer for the note it belongs to. */
export type ReplyInput = {
  uuid: string;
  text: string;
  comment: boolean;
  /** Where the model that wrote it ran. A local model's reply is hidden from cloud models. */
  locality: Locality;
};

/** What only the orchestrator can start, never a model. */
export type GraphActions = {
  memoryDependencies?: WriteToolDeps;
  investigations?: Investigations;
  recentlyWritten?: (id: number) => boolean;
  /** When the AI last wrote to this entry, in milliseconds since 1970. Kept for a minute. */
  lastWrittenAt?: (id: number) => number | null;
  saveChat: (input: SaveChatInput, toolContext: ToolContext) => Promise<ToolOutput>;
  /** Adds a reply as one block of plain words. A comment gets a comment after it, a block a child. */
  postReply: (reply: ReplyInput) => Promise<string[]>;
  /** Takes back a change that offered Undo. False when this Orchestrator process no longer knows it. */
  undoChange: (approvalId: string) => Promise<boolean>;
};

export type Applied = {
  /** For the model (may list block ids). */
  summary: string;
  /** For the card (short, no ids). */
  short: string;
  targetUuids: string[];
  /** New blocks/pages, remembered as the AI's own in this chat. */
  created?: string[];
  /** Takes the change back, or throws why it can't. */
  undo?: () => Promise<void>;
};

/** `isUnreviewed`: a setting let it through, so nobody has read it. */
export type ApplyOpts = {
  isUnreviewed?: boolean;
  signal?: AbortSignal;
  progress?: (done: number, total: number) => void;
};
export type Prepared = {
  approval: ApprovalRequest;
  /** Runs the change exactly as previewed. */
  apply: (applyOptions: ApplyOpts) => Promise<Applied>;
  cleanup?: () => Promise<void>;
  targetUuids: string[];
  /** For edits/deletes: the blocks that must all be the AI's own (this chat) for autoApply "own". */
  ownTargets?: string[];
  /** Always a card in a panel chat. A connected app follows its own Ask or Allow setting. */
  asksInChats?: boolean;
  /** The connected-app setting that covers this change, where the tool's own one doesn't. */
  appCategory?: keyof AppAccess;
  /** What a local model writes here is marked, so cloud models can't read it. */
  isKeptLocal?: boolean;
  /** A memory that is saved without a card, with Undo on its line. */
  isSilent?: boolean;
};

export type GraphWrites = { tools: ToolDef[]; localTools: LocalTool[]; actions: GraphActions };

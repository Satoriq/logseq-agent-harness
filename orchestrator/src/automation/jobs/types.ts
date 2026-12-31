import type { AiTagNames } from '../../../../core/src/contracts/ai-tag.ts';
import type { ApprovalView } from '../../../../core/src/contracts/approval.ts';
import type { GraphPort } from '../../../../core/src/contracts/graph-port.ts';
import type { ScheduledJob } from '../../../../core/src/contracts/scheduled-jobs.ts';
import type { GNode, PropertyInfo } from '../../../../core/src/graph/graph-entities.ts';
import type { Approvals } from '../../approvals/approval-queue/index.ts';
import type { ChatStore } from '../../chats/chat-store/index.ts';
import type { TurnRunner } from '../../chats/turn-runner/index.ts';
import type { AuditLog } from '../../observability/audit-log/index.ts';
import type { Policy } from '../../policy/privacy-policy/index.ts';
import type { GraphActions, WriteToolDeps } from '../../tools/graph-write-tools/index.ts';

export type JobDependencies = {
  file: string;
  store: ChatStore;
  turns: TurnRunner;
  approvals: Approvals;
  audit: AuditLog;
  reader: GraphPort<GNode, PropertyInfo>;
  policy: Policy;
  ensureGraph: () => Promise<void>;
  graph: () => string | null;
  /** Logseq is open with the plugin. Without it nobody sees a card, and notes are not kept in step. */
  isLogseqOpen: () => boolean;
  /** Work of another kind goes on in the background, so a job waits its turn. */
  isOtherWorking?: () => Promise<boolean>;
  actions: GraphActions;
  writes: WriteToolDeps;
  readonly writable: boolean;
  aiTagNames: () => Promise<AiTagNames>;
  now?: () => number;
};

/** What a job's task in Logseq says, so that a difference is a change the user made there. */
export type TaskState = { name: string; status: string; scheduled: number | null };

/** `key` is what the condition is about: the changed note itself, or its page. */
export type WatchedNote = { key: string; uuid: string; changedAt: number };

/** A job as its file keeps it. The panel gets it without the fields below. */
export type StoredJob = ScheduledJob & {
  /** The graph it was made in. It runs only there. */
  graph: string;
  /** Notes the trigger already held for, or the journal day it started on: only something new starts the job. */
  known: number[];
  /** Notes that wait for a run. Ids only. */
  pending: string[];
  /** Changed notes that the job's condition is asked about again. Ids only. */
  watched?: WatchedNote[];
  /** Failed runs in a row. */
  failures: number;
  /** The end of the last finished run, to see whether notes changed since. */
  lastEndedAt?: number;
  today?: { day: number; runs: number };
  shown?: TaskState;
};

/** A card of a run that waits for the user. Kept in memory: it ends with the Orchestrator. */
export type WaitingCard = { runId: string; job: StoredJob; chatId: string; card: ApprovalView; since: number };

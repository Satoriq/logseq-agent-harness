import type { WarningCode } from './warning-codes.ts';
import type { ApprovalOutcome, ApprovalView } from './approval.ts';
import type { PlanUsage, ProviderEvent } from './provider.ts';
import type { TurnTrace } from '../observability/turn-traces.ts';
import type { Locality } from '../policy/privacy-policy.ts';
import type { RagSource } from '../rag/rag-chunker.ts';

export type { RagSource } from '../rag/rag-chunker.ts';

/**
 * The events a chat's event log carries to a panel: streamed live over SSE or long-poll, and
 * replayed from the chat's stored activity. The Orchestrator and the browser-local engine both emit
 * them; the panel reads them only after `parseOrchestratorEvent` (orchestrator-event-parser.ts) checked them.
 */
export const ORCHESTRATOR_EVENT = {
  logHello: 'log.hello',
  logGap: 'log.gap',
  turnQueued: 'turn.queued',
  turnDequeued: 'turn.dequeued',
  turnQueueFailed: 'turn.queue.failed',
  turnStart: 'turn.start',
  turnEnd: 'turn.end',
  turnTimeoutWarning: 'turn.timeout.warning',
  turnTimeoutContinued: 'turn.timeout.continued',
  turnTrace: 'turn.trace',
  modelStart: 'model.start',
  modelFirstToken: 'model.first_token',
  modelEnd: 'model.end',
  ragContext: 'rag.context',
  textDelta: 'text.delta',
  textPreview: 'text.preview',
  thinkingDelta: 'thinking.delta',
  status: 'status',
  notice: 'notice',
  error: 'error',
  toolStart: 'tool.start',
  toolEnd: 'tool.end',
  toolWaiting: 'tool.waiting',
  planUsage: 'plan.usage',
  approvalRequest: 'approval.request',
  approvalApplying: 'approval.applying',
  approvalProgress: 'approval.progress',
  approvalResolved: 'approval.resolved',
  approvalUndoable: 'approval.undoable',
  editorOpenPage: 'editor.open_page',
  editorOpenBlock: 'editor.open_block',
  editorRenamePage: 'editor.rename_page',
  editorEditing: 'editor.editing',
  notesSearch: 'notes.search',
  memorySuggestions: 'memory.suggestions',
  chatNotSaved: 'memory.chat_not_saved',
  inboxChanged: 'inbox.changed',
  jobsChanged: 'jobs.changed',
} as const;

export type OrchestratorEventType = (typeof ORCHESTRATOR_EVENT)[keyof typeof ORCHESTRATOR_EVENT];

export type ModelOperation = 'chat' | 'rag_rerank';

/**
 * Why the Orchestrator asks the panel's note index: a model's search_knowledge call (looser matches)
 * or the close matches added to a message automatically (for the Logseq AI app, which has no index).
 */
export type NoteSearchPurpose = 'automatic' | 'requested';

/**
 * What each event's `data` holds. Fields a producer may leave out are optional; the consumer picks
 * its own fallback text. Lifecycle events never fail to parse, so a turn always ends in the panel.
 */
export type OrchestratorEventPayloads = {
  [ORCHESTRATOR_EVENT.logHello]: Record<string, never>;
  [ORCHESTRATOR_EVENT.logGap]: Record<string, never>;
  [ORCHESTRATOR_EVENT.turnQueued]: {
    id: string;
    text: string;
    provider: string;
    model: string;
    queuedAt?: number;
    position?: number;
  };
  [ORCHESTRATOR_EVENT.turnDequeued]: { id: string };
  [ORCHESTRATOR_EVENT.turnQueueFailed]: { id: string; message?: string };
  [ORCHESTRATOR_EVENT.turnStart]: {
    provider: string;
    model: string;
    effort?: string;
    locality?: Locality;
    web?: boolean;
    /** Set by the browser-local engine. */
    local?: boolean;
  };
  [ORCHESTRATOR_EVENT.turnEnd]: {
    stopReason?: string;
    elapsedMs?: number;
    usage?: Record<string, number>;
    fast?: boolean;
    /** The stored reply, for branching from it. Absent when nothing was stored. */
    messageId?: string;
  };
  [ORCHESTRATOR_EVENT.turnTimeoutWarning]: { elapsedMs: number; remainingMs: number; timeoutMs: number };
  [ORCHESTRATOR_EVENT.turnTimeoutContinued]: Record<string, never>;
  [ORCHESTRATOR_EVENT.turnTrace]: { trace: TurnTrace };
  /** Model-call timing for the turn trace; a panel doesn't show these. */
  [ORCHESTRATOR_EVENT.modelStart]: {
    callId: string;
    operation: ModelOperation;
    provider: string;
    model: string;
    contextTokens?: number;
    contextWindowTokens?: number;
  };
  [ORCHESTRATOR_EVENT.modelFirstToken]: { callId: string };
  [ORCHESTRATOR_EVENT.modelEnd]: {
    callId: string;
    ok: boolean;
    usage?: Record<string, number>;
    contextTokens?: number;
    contextWindowTokens?: number;
    error?: string;
  };
  [ORCHESTRATOR_EVENT.ragContext]: {
    sources: RagSource[];
    state?: string;
    sourceCount?: number;
    partial?: boolean;
    /** Set when note retrieval failed and the turn went on without it. */
    message?: string;
  };
  [ORCHESTRATOR_EVENT.textDelta]: { text: string };
  [ORCHESTRATOR_EVENT.textPreview]: { text: string };
  [ORCHESTRATOR_EVENT.thinkingDelta]: { text: string };
  [ORCHESTRATOR_EVENT.status]: { text?: string };
  [ORCHESTRATOR_EVENT.notice]: { message: string; code?: WarningCode };
  [ORCHESTRATOR_EVENT.error]: { message?: string };
  [ORCHESTRATOR_EVENT.toolStart]: { callId: string; name: string; label?: string };
  [ORCHESTRATOR_EVENT.toolEnd]: { callId: string; label?: string; ok: boolean; summary?: string; hiddenCount?: number };
  [ORCHESTRATOR_EVENT.toolWaiting]: { callId: string; label?: string };
  [ORCHESTRATOR_EVENT.planUsage]: PlanUsage;
  [ORCHESTRATOR_EVENT.approvalRequest]: ApprovalView;
  [ORCHESTRATOR_EVENT.approvalApplying]: { id: string };
  [ORCHESTRATOR_EVENT.approvalProgress]: { id: string; done: number; total: number };
  [ORCHESTRATOR_EVENT.approvalResolved]: { id: string; outcome: ApprovalOutcome; detail: string };
  /** The Orchestrator can take this applied change back. Comes after `approval.resolved`. */
  [ORCHESTRATOR_EVENT.approvalUndoable]: { id: string };
  [ORCHESTRATOR_EVENT.editorOpenPage]: { title: string };
  [ORCHESTRATOR_EVENT.editorOpenBlock]: { uuid: string };
  [ORCHESTRATOR_EVENT.editorRenamePage]: {
    id: string;
    oldTitle: string;
    newTitle: string;
    pageUuid: string;
    graph?: string;
  };
  /** Which block has the cursor? The answer is its id. */
  [ORCHESTRATOR_EVENT.editorEditing]: { id: string; graph?: string };
  [ORCHESTRATOR_EVENT.notesSearch]: {
    lexical?: { offset: number; limit: number; include: string[] };
    policyDigest?: string;
    id: string;
    query: string;
    locality: Locality;
    graph: string;
    purpose?: NoteSearchPurpose;
    /** Search only what belongs to this project. */
    project?: string;
    /** Look for saved chats too. The Orchestrator still decides which of them the model gets. */
    pastChats?: true;
    /** The block that starts the saved copy of the asking chat: that one is left out. */
    askingChat?: string;
    /** The blocks that start the only saved chats to search. With `project` and without this, none is searched. */
    projectChats?: string[];
    /** How many notes and pictures to find. Left out: as every search does. */
    hybridWords?: number;
    hybridVectors?: number;
    bm25Cutoff?: number;
    gemmaCutoff?: number;
    rrfLimit?: number;
    rrf?: boolean;
    notes?: number;
    pictures?: number;
  };
  [ORCHESTRATOR_EVENT.memorySuggestions]: { count: number };
  /**
   * Banned words kept chats out of Logseq. `title` names a single chat, unless the word is in the title itself;
   * `removed` counts the chats whose earlier copy was deleted.
   */
  [ORCHESTRATOR_EVENT.chatNotSaved]: {
    count: number;
    removed: number;
    title?: string;
    chats?: { id: string; graph: string; title?: string }[];
  };
  [ORCHESTRATOR_EVENT.inboxChanged]: { state: string };
  /** A job was changed, started or ended. */
  [ORCHESTRATOR_EVENT.jobsChanged]: { id: string };
};

/** The fields every event carries, whatever its type. */
export type OrchestratorEventEnvelope = {
  seq: number;
  /** Changes every time the Orchestrator starts; a client that sees a new epoch reloads the chat. */
  epoch: string;
  ts: number;
  turnId?: string;
};

/** One event of a known type; `type` narrows `data`. */
export type OrchestratorEventOf<Type extends OrchestratorEventType> = OrchestratorEventEnvelope & {
  type: Type;
  data: OrchestratorEventPayloads[Type];
};

export type OrchestratorEvent = { [Type in OrchestratorEventType]: OrchestratorEventOf<Type> }[OrchestratorEventType];

/** An event's type and data, before a log gives it a place (seq, epoch, ts). */
export type OrchestratorEventBody = {
  [Type in OrchestratorEventType]: { type: Type; data: OrchestratorEventPayloads[Type] };
}[OrchestratorEventType];

/**
 * Pairs a type with its data. A generic `Type` is the one case TypeScript can't match to its union
 * member by itself; the signature already ties `data` to `type`, so the cast adds nothing unchecked.
 */
export function eventBody<Type extends OrchestratorEventType>(
  type: Type,
  data: OrchestratorEventPayloads[Type],
): OrchestratorEventBody {
  return { type, data } as OrchestratorEventBody;
}

/** A provider's stream event as a log body: every provider event type is also an Orchestrator event type. */
export function providerEventBody(event: ProviderEvent): OrchestratorEventBody {
  const { type, ...data } = event;
  return eventBody(type, data as OrchestratorEventPayloads[typeof type]);
}

/** Emits one event of a known type into the current chat (a tool's context, the apps channel). */
export type OrchestratorEventEmitter = <Type extends OrchestratorEventType>(
  type: Type,
  data: OrchestratorEventPayloads[Type],
) => void;

/** A chat's event log as the shared tool and approval code sees it. */
export type OrchestratorEventSink = {
  append<Type extends OrchestratorEventType>(
    type: Type,
    data: OrchestratorEventPayloads[Type],
    turnId?: string,
  ): unknown;
};

/** Gives a body its place in a log: the one cast-free way to build a `OrchestratorEvent`. */
export function orchestratorEvent(envelope: OrchestratorEventEnvelope, body: OrchestratorEventBody): OrchestratorEvent {
  return { ...envelope, ...body };
}

const APPROVAL_EVENT_TYPES: ReadonlySet<string> = new Set<OrchestratorEventType>([
  ORCHESTRATOR_EVENT.approvalRequest,
  ORCHESTRATOR_EVENT.approvalApplying,
  ORCHESTRATOR_EVENT.approvalProgress,
  ORCHESTRATOR_EVENT.approvalResolved,
  ORCHESTRATOR_EVENT.approvalUndoable,
]);

export type ApprovalEvent = Extract<
  OrchestratorEvent,
  {
    type:
      | typeof ORCHESTRATOR_EVENT.approvalRequest
      | typeof ORCHESTRATOR_EVENT.approvalApplying
      | typeof ORCHESTRATOR_EVENT.approvalProgress
      | typeof ORCHESTRATOR_EVENT.approvalResolved
      | typeof ORCHESTRATOR_EVENT.approvalUndoable;
  }
>;

/** A filter for one event type, e.g. `events.filter(isEventType(ORCHESTRATOR_EVENT.turnEnd))`. */
export function isEventType<Type extends OrchestratorEventType>(
  type: Type,
): (event: OrchestratorEvent) => event is Extract<OrchestratorEvent, { type: Type }> {
  return (event): event is Extract<OrchestratorEvent, { type: Type }> => event.type === type;
}

/** A change card's request, start, progress or result. */
export function isApprovalEvent(event: OrchestratorEvent): event is ApprovalEvent {
  return APPROVAL_EVENT_TYPES.has(event.type);
}

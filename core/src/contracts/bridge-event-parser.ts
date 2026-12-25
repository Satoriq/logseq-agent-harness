import { readWarningCode } from './warning-codes.ts';
import { readFiniteNumber, readBoolean, requiredText, readText, type Data } from '../shared/field-readers.ts';
import { isRecord, isUuid } from '../shared/guards.ts';
import { omitUndefined } from '../shared/objects.ts';
import { readTurnTrace } from '../observability/turn-trace-reader.ts';
import type { ApprovalOutcome } from './approval.ts';
import { readApprovalView } from './approval-view-reader.ts';
import {
  BRIDGE_EVENT,
  type BridgeEvent,
  type BridgeEventEnvelope,
  type BridgeEventPayloads,
  type BridgeEventType,
} from './bridge-events.ts';
import { isSearchCutoff, searchNumber } from './search-settings.ts';
import type { PlanUsage } from './provider.ts';
import type { Locality } from '../policy/privacy-policy.ts';
import type { RagSource } from '../rag/rag-chunker.ts';

type PayloadReader<Type extends BridgeEventType> = (
  data: Data,
  envelope: BridgeEventEnvelope,
) => BridgeEventPayloads[Type] | null;

const CHAT_IDENTIFIER = /^[a-zA-Z0-9_-]+$/;
const APPROVAL_OUTCOMES: ReadonlySet<string> = new Set<ApprovalOutcome>(['applied', 'rejected', 'failed', 'aborted']);

/** Events about one job (a card, a queued turn) are useless without its id. */
function withId<Fields extends object>(data: Data, fields: Fields): ({ id: string } & Fields) | null {
  const id = readText(data.id);
  return id ? { id, ...fields } : null;
}

function readLocality(value: unknown): Locality | undefined {
  return value === 'local' || value === 'cloud' ? value : undefined;
}

function ragSource(value: unknown): RagSource | undefined {
  if (!isRecord(value)) return undefined;

  return requiredText(value, ['uuid', 'label']) ?? undefined;
}

function optionalCutoff(value: unknown) {
  return isSearchCutoff(value) ? value : undefined;
}

function lexicalPage(raw: unknown) {
  if (!isRecord(raw)) return undefined;

  const { offset, limit } = raw;
  if (typeof offset !== 'number' || typeof limit !== 'number') return undefined;

  const include = Array.isArray(raw.include)
    ? raw.include.filter((item): item is string => typeof item === 'string')
    : [];
  return { offset, limit, include };
}

function planUsage(data: Data): PlanUsage {
  return {
    status: readText(data.status) ?? 'unknown',
    ...omitUndefined({
      window: readText(data.window),
      used: readFiniteNumber(data.used),
      resetsAt: readFiniteNumber(data.resetsAt),
      credits: readBoolean(data.credits),
    }),
  };
}

function numericRecord(value: unknown): Record<string, number> | undefined {
  if (!isRecord(value)) return undefined;

  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, number] => readFiniteNumber(entry[1]) !== undefined),
  );
}

const readEmptyPayload = (): Record<string, never> => ({});

const READERS: { [Type in BridgeEventType]: PayloadReader<Type> } = {
  [BRIDGE_EVENT.logHello]: readEmptyPayload,
  [BRIDGE_EVENT.logGap]: readEmptyPayload,
  [BRIDGE_EVENT.turnQueued]: (data) =>
    withId(data, {
      text: readText(data.text) ?? '',
      provider: readText(data.provider) ?? '',
      model: readText(data.model) ?? '',
      ...omitUndefined({ queuedAt: readFiniteNumber(data.queuedAt), position: readFiniteNumber(data.position) }),
    }),
  [BRIDGE_EVENT.turnDequeued]: (data) => withId(data, {}),
  [BRIDGE_EVENT.turnQueueFailed]: (data) => withId(data, omitUndefined({ message: readText(data.message) })),
  [BRIDGE_EVENT.turnStart]: (data) => ({
    provider: readText(data.provider) ?? '',
    model: readText(data.model) ?? '',
    ...omitUndefined({
      effort: readText(data.effort),
      locality: readLocality(data.locality),
      web: readBoolean(data.web),
      local: readBoolean(data.local),
    }),
  }),
  [BRIDGE_EVENT.turnEnd]: (data) =>
    omitUndefined({
      stopReason: readText(data.stopReason),
      elapsedMs: readFiniteNumber(data.elapsedMs),
      usage: numericRecord(data.usage),
      fast: readBoolean(data.fast),
      messageId: readText(data.messageId),
    }),
  [BRIDGE_EVENT.turnTimeoutWarning]: (data) => {
    const [elapsedMs, remainingMs, timeoutMs] = [data.elapsedMs, data.remainingMs, data.timeoutMs].map(
      readFiniteNumber,
    );
    if (elapsedMs === undefined || remainingMs === undefined || timeoutMs === undefined) return null;

    return { elapsedMs, remainingMs, timeoutMs };
  },
  [BRIDGE_EVENT.turnTimeoutContinued]: readEmptyPayload,
  [BRIDGE_EVENT.turnTrace]: (data, envelope) => {
    const trace = readTurnTrace(data.trace, envelope.turnId);
    return trace ? { trace } : null;
  },
  [BRIDGE_EVENT.modelStart]: (data) => {
    const fields = requiredText(data, ['callId', 'provider', 'model']);
    const operation = data.operation === 'rag_rerank' ? 'rag_rerank' : 'chat';
    return (
      fields && {
        ...fields,
        operation,
        ...omitUndefined({
          contextTokens: readFiniteNumber(data.contextTokens),
          contextWindowTokens: readFiniteNumber(data.contextWindowTokens),
        }),
      }
    );
  },
  [BRIDGE_EVENT.modelFirstToken]: (data) => requiredText(data, ['callId']),
  [BRIDGE_EVENT.modelEnd]: (data) => {
    const fields = requiredText(data, ['callId']);
    return (
      fields && {
        ...fields,
        ok: data.ok === true,
        ...omitUndefined({
          usage: numericRecord(data.usage),
          contextTokens: readFiniteNumber(data.contextTokens),
          contextWindowTokens: readFiniteNumber(data.contextWindowTokens),
          error: readText(data.error),
        }),
      }
    );
  },
  [BRIDGE_EVENT.ragContext]: (data) => ({
    sources: Array.isArray(data.sources) ? data.sources.map(ragSource).filter((source) => source !== undefined) : [],
    ...omitUndefined({
      message: readText(data.message),
      state: readText(data.state),
      sourceCount: readFiniteNumber(data.sourceCount),
      partial: readBoolean(data.partial),
    }),
  }),
  [BRIDGE_EVENT.textPreview]: (data) => ({ text: readText(data.text) ?? '' }),
  [BRIDGE_EVENT.textDelta]: (data) => ({ text: readText(data.text) ?? '' }),
  [BRIDGE_EVENT.thinkingDelta]: (data) => ({ text: readText(data.text) ?? '' }),
  [BRIDGE_EVENT.status]: (data) => omitUndefined({ text: readText(data.text) }),
  [BRIDGE_EVENT.notice]: (data) => {
    const code = readWarningCode(data.code);
    return { message: readText(data.message) ?? '', ...(code ? { code } : {}) };
  },
  [BRIDGE_EVENT.error]: (data) => omitUndefined({ message: readText(data.message) }),
  [BRIDGE_EVENT.toolStart]: (data) => ({
    callId: readText(data.callId) ?? '',
    name: readText(data.name) ?? '',
    ...omitUndefined({ label: readText(data.label) }),
  }),
  [BRIDGE_EVENT.toolEnd]: (data) => ({
    callId: readText(data.callId) ?? '',
    ok: data.ok === true,
    ...omitUndefined({
      label: readText(data.label),
      summary: readText(data.summary),
      hiddenCount: readFiniteNumber(data.hiddenCount),
    }),
  }),
  [BRIDGE_EVENT.toolWaiting]: (data) => ({
    callId: readText(data.callId) ?? '',
    ...omitUndefined({ label: readText(data.label) }),
  }),
  [BRIDGE_EVENT.planUsage]: planUsage,
  [BRIDGE_EVENT.approvalRequest]: readApprovalView,
  [BRIDGE_EVENT.approvalApplying]: (data) => withId(data, {}),
  [BRIDGE_EVENT.approvalProgress]: (data) => {
    const [done, total] = [data.done, data.total].map(readFiniteNumber);
    return done === undefined || total === undefined ? null : withId(data, { done, total });
  },
  [BRIDGE_EVENT.approvalResolved]: (data) => {
    const outcome = readText(data.outcome);
    if (outcome === undefined || !APPROVAL_OUTCOMES.has(outcome)) return null;

    return withId(data, { outcome: outcome as ApprovalOutcome, detail: readText(data.detail) ?? '' });
  },
  [BRIDGE_EVENT.approvalUndoable]: (data) => withId(data, {}),
  [BRIDGE_EVENT.editorOpenPage]: (data) => requiredText(data, ['title']),
  [BRIDGE_EVENT.editorOpenBlock]: (data) => requiredText(data, ['uuid']),
  [BRIDGE_EVENT.editorRenamePage]: (data) => {
    const fields = requiredText(data, ['id', 'oldTitle', 'newTitle', 'pageUuid']);
    return fields && { ...fields, ...omitUndefined({ graph: readText(data.graph) }) };
  },
  [BRIDGE_EVENT.editorEditing]: (data) => withId(data, omitUndefined({ graph: readText(data.graph) })),
  [BRIDGE_EVENT.notesSearch]: (data) => {
    const fields = requiredText(data, ['id', 'query', 'graph']);
    const automatic = data.purpose === 'automatic' ? { purpose: 'automatic' as const } : {};
    const ids = omitUndefined({ project: readText(data.project), askingChat: readText(data.askingChat) });
    const pastChats = data.pastChats === true ? { pastChats: true as const } : {};
    const projectChats = Array.isArray(data.projectChats)
      ? {
          projectChats: data.projectChats.flatMap((id: unknown) =>
            typeof id === 'string' && isUuid(id) ? id.toLowerCase() : [],
          ),
        }
      : {};
    const locality = readLocality(data.locality) ?? 'cloud';
    const counts = omitUndefined({
      lexical: lexicalPage(data.lexical),
      policyDigest: readText(data.policyDigest),
      hybridWords: searchNumber('hybridWords', data.hybridWords) ?? undefined,
      hybridVectors: searchNumber('hybridVectors', data.hybridVectors) ?? undefined,
      bm25Cutoff: optionalCutoff(data.bm25Cutoff),
      gemmaCutoff: optionalCutoff(data.gemmaCutoff),
      rrf: readBoolean(data.rrf),
      notes: searchNumber('notes', data.notes) ?? undefined,
      pictures: searchNumber('pictures', data.pictures) ?? undefined,
    });
    return fields && { ...fields, locality, ...automatic, ...ids, ...pastChats, ...projectChats, ...counts };
  },
  [BRIDGE_EVENT.memorySuggestions]: (data) => (typeof data.count === 'number' ? { count: data.count } : null),
  [BRIDGE_EVENT.chatNotSaved]: (data) => {
    if (typeof data.count !== 'number') return null;

    const removed = typeof data.removed === 'number' ? data.removed : 0;
    const chats = Array.isArray(data.chats)
      ? data.chats.flatMap((chat: unknown) => {
          if (!isRecord(chat)) return [];

          const id = readText(chat.id);
          const graph = readText(chat.graph);
          if (!id || !CHAT_IDENTIFIER.test(id) || !graph) return [];

          return [{ id, graph, ...omitUndefined({ title: readText(chat.title) }) }];
        })
      : undefined;
    return {
      count: data.count,
      removed,
      ...omitUndefined({ title: readText(data.title), chats: chats?.length === data.count ? chats : undefined }),
    };
  },
  [BRIDGE_EVENT.inboxChanged]: (data) => requiredText(data, ['state']),
  [BRIDGE_EVENT.jobsChanged]: (data) => requiredText(data, ['id']),
};

function isBridgeEventType(type: string): type is BridgeEventType {
  return Object.hasOwn(READERS, type);
}

/** The envelope of a raw event, or null when it isn't one; an unknown type still has a cursor. */
export function readBridgeEventEnvelope(raw: unknown): (BridgeEventEnvelope & { type: string; data: Data }) | null {
  if (!isRecord(raw) || typeof raw.type !== 'string') return null;

  const seq = readFiniteNumber(raw.seq);
  const ts = readFiniteNumber(raw.ts);
  if (seq === undefined || ts === undefined) return null;

  const turnId = readText(raw.turnId);
  return {
    seq,
    ts,
    epoch: readText(raw.epoch) ?? '',
    type: raw.type,
    data: isRecord(raw.data) ? raw.data : {},
    ...omitUndefined({ turnId }),
  };
}

/**
 * Checks an event from the Bridge's stream or a chat's stored activity before the panel acts on
 * it. Returns null for an unknown type or a payload that fails its type's checks, so no consumer
 * ever reads an unchecked field.
 */
export function parseBridgeEvent(raw: unknown): BridgeEvent | null {
  const envelope = readBridgeEventEnvelope(raw);
  if (!envelope || !isBridgeEventType(envelope.type)) return null;

  const { type, data, ...head } = envelope;
  const reader = READERS[type] as PayloadReader<BridgeEventType>;
  const payload = reader(data, head);
  return payload ? ({ ...head, type, data: payload } as BridgeEvent) : null;
}

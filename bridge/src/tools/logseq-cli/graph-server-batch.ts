import { errorMessage } from '../../../../core/src/shared/errors.ts';
import { readRecord, readText } from '../../../../core/src/shared/field-readers.ts';
import { invokeGraphServer } from './graph-server-client.ts';
import type { GraphServerAddress } from './graph-server-client.ts';

/**
 * Changes sent to Logseq's graph server as one batch. It starts with guards: when a note is no longer what the card
 * showed, Logseq refuses the whole batch. The operations are the ones that the `logseq` command sends (2.0.4).
 */

/** A property value: a page, tag or fixed choice by its id or name in the database, or a plain value. */
export type OperationValue = { id: number } | { ident: string } | string | number | boolean;

export type BlockGuard = { uuid: string; text?: string; parentId?: number };

export type BlockOperation =
  | { kind: 'save-text'; uuid: string; text: string }
  | { kind: 'set-property'; uuid: string; ident: string; value: OperationValue }
  | { kind: 'remove-property'; uuid: string; ident: string }
  | { kind: 'remove-value'; uuid: string; ident: string; id: number }
  | { kind: 'delete'; uuids: readonly string[] }
  /** Under the target, or right after it. */
  | { kind: 'insert'; uuid: string; text: string; target: string; place: 'first-child' | 'last-child' | 'after' };

export type GraphBatch = {
  graph: string;
  /** As in a CliRequest. */
  root?: string | null;
  /** Must be true: set only by the approved-write path. */
  allowWrite: boolean;
  guards: readonly BlockGuard[];
  operations: readonly BlockOperation[];
};

/** `unavailable`: nothing was sent or nothing was written, so the `logseq` command can do it. */
export type BatchOutcome = 'accepted' | 'outdated' | 'unavailable';

const BATCH_METHOD = 'thread-api/apply-outliner-ops';
/** Logseq records a batch for its own Undo only when it has a name. */
const BATCH_OPTIONS = ['^ ', '~:outliner-op', '~:logseq-ai-change'];
const TEXT_ATTRIBUTE = '~:block/title';
const PARENT_ATTRIBUTE = '~:block/parent';
const UUID_ATTRIBUTE = '~:block/uuid';
const NO_OPTIONS = ['^ '];
const NEEDS_ESCAPE = /^[~^`]/;
/** What Logseq says when a guard doesn't match, or when the guarded block is gone. */
const GUARD_FAILURE = /db\.fn\/cas failed|Nothing found for entity id/;
const NO_ANSWER = 'no answer';
const NOT_LISTENING = 'ECONNREFUSED';

const keyword = (name: string): string => `~:${name}`;
const uuidValue = (uuid: string): string => `~u${uuid.toLowerCase()}`;
const textValue = (text: string): string => (NEEDS_ESCAPE.test(text) ? `~${text}` : text);
const lookup = (uuid: string): unknown[] => [UUID_ATTRIBUTE, uuidValue(uuid)];

function propertyValue(value: OperationValue): unknown {
  if (typeof value === 'string') return textValue(value);
  if (typeof value !== 'object') return value;

  return 'id' in value ? value.id : keyword(value.ident);
}

/** Replacing a value with itself fails unless it still is that value. */
function guardChanges({ uuid, text, parentId }: BlockGuard): unknown[] {
  const guard = (attribute: string, value: unknown): unknown[] => [
    '~:db.fn/cas',
    lookup(uuid),
    attribute,
    value,
    value,
  ];
  return [
    ...(text === undefined ? [] : [guard(TEXT_ATTRIBUTE, textValue(text))]),
    ...(parentId === undefined ? [] : [guard(PARENT_ATTRIBUTE, parentId)]),
  ];
}

function insertOptions(place: 'first-child' | 'last-child' | 'after'): unknown[] {
  return [
    ...['^ ', '~:sibling?', place === 'after', '~:bottom?', place === 'last-child'],
    ...['~:keep-uuid?', true, '~:replace-empty-target?', false],
  ];
}

function toOutlinerOperation(operation: BlockOperation): unknown[] {
  switch (operation.kind) {
    case 'save-text': {
      const block = ['^ ', UUID_ATTRIBUTE, uuidValue(operation.uuid), TEXT_ATTRIBUTE, textValue(operation.text)];
      return [keyword('logseq.outliner/save-block-input'), [block, NO_OPTIONS]];
    }
    case 'insert': {
      const block = ['^ ', TEXT_ATTRIBUTE, textValue(operation.text), UUID_ATTRIBUTE, uuidValue(operation.uuid)];
      const target = uuidValue(operation.target);
      return [keyword('logseq.outliner/insert-blocks-input'), [[block], target, insertOptions(operation.place)]];
    }
    case 'set-property':
      return [
        keyword('batch-set-property'),
        [[uuidValue(operation.uuid)], keyword(operation.ident), propertyValue(operation.value), NO_OPTIONS],
      ];
    case 'remove-property':
      return [keyword('batch-remove-property'), [[uuidValue(operation.uuid)], keyword(operation.ident), NO_OPTIONS]];
    case 'remove-value':
      return [
        keyword('batch-delete-property-value'),
        [[uuidValue(operation.uuid)], keyword(operation.ident), operation.id, NO_OPTIONS],
      ];
    case 'delete':
      return [keyword('delete-blocks'), [operation.uuids.map(uuidValue), NO_OPTIONS]];
  }
}

export function batchArguments(repo: string, { guards, operations }: GraphBatch): string {
  const guarded = guards.flatMap(guardChanges);
  const outlinerOperations = [
    ...(guarded.length > 0 ? [[keyword('transact'), [guarded, NO_OPTIONS]]] : []),
    ...operations.map(toOutlinerOperation),
  ];
  return JSON.stringify([repo, outlinerOperations, BATCH_OPTIONS]);
}

function wasNeverSent(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === NOT_LISTENING;
}

/**
 * "Accepted" is only what Logseq says. A version that doesn't know an operation skips it and still answers "ok", so
 * the caller reads the notes afterwards. Without an answer nobody knows what was written, and that is an error.
 */
export async function sendGraphBatch(
  { repo, port }: GraphServerAddress,
  batch: GraphBatch,
  timeoutMs: number,
): Promise<BatchOutcome> {
  const call = { method: BATCH_METHOD, argsTransit: batchArguments(repo, batch) };

  try {
    // A connection that was kept open can end while it is used, and then a change could be sent twice.
    const answer = readRecord(JSON.parse(await invokeGraphServer(port, call, { timeoutMs, isNewConnection: true })));
    if (answer.ok === true) return 'accepted';

    return GUARD_FAILURE.test(readText(readRecord(answer.error).message) ?? '') ? 'outdated' : 'unavailable';
  } catch (error) {
    if (wasNeverSent(error)) return 'unavailable';

    throw new Error(
      `Logseq did not confirm the change, so look at the notes first (${errorMessage(error, NO_ANSWER)}).`,
      {
        cause: error,
      },
    );
  }
}

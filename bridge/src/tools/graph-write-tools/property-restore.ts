import { ednUuids } from '../../graph/edn-serialization.ts';
import { INLINE_PROPERTY_TYPES, resultRows } from '../../graph/graph-entities/index.ts';
import type { GNode, PropertyInfo } from '../../graph/graph-entities/index.ts';
import { STATUS_IDENT } from '../../graph/graph-idents.ts';
import type { PropEntry, PropValue } from '../../../../core/src/graph/graph-entities.ts';
import type { BlockOperation, OperationValue } from '../logseq-cli/index.ts';
import type { GraphWriter } from './graph-writer.ts';

/** What Undo needs to put a block's fields back: the values as Logseq stores them. */

const STORED_BLOCKS_QUERY = '[:find (pull ?b [*]) :in $ [?uuid ...] :where [?b :block/uuid ?uuid]]';
const NUMBER_TYPE = 'number';

/** A block with the plain values (dates, numbers, checkboxes) that a normal read shows as text. */
export type StoredBlock = { node: GNode; stored: Record<string, unknown> };

export async function readStored(writer: GraphWriter, nodes: readonly GNode[]): Promise<StoredBlock[]> {
  const uuids = nodes.flatMap(({ uuid }) => (uuid ? [uuid] : []));
  const result = await writer.dependencies.run({
    command: ['query'],
    graph: writer.graph,
    options: { query: STORED_BLOCKS_QUERY, inputs: `[${ednUuids(uuids)}]` },
    viaServer: true,
  });
  const rows = result.ok ? resultRows(result.json) : [];
  return nodes.map((node) => ({ node, stored: rows.find((row) => row['db/id'] === node.id) ?? {} }));
}

function isInline(info: PropertyInfo): boolean {
  return info.type !== null && INLINE_PROPERTY_TYPES.has(info.type);
}

function isPlainValue(value: unknown): value is string | number | boolean {
  return ['string', 'number', 'boolean'].includes(typeof value);
}

function storedValue(value: PropValue, info: PropertyInfo): OperationValue {
  if (value.target) return { id: value.target.id };

  const choice = info.choices.find(({ title }) => title === value.text);
  if (choice) return { id: choice.id };

  return info.type === NUMBER_TYPE ? Number(value.raw) : value.raw;
}

function valuesOf({ info, values }: PropEntry, stored: Record<string, unknown>): OperationValue[] {
  if (!isInline(info)) return values.map((value) => storedValue(value, info));

  return [stored[info.ident]].flat().filter(isPlainValue);
}

/** Sets one property of a block back to what it was. */
export function restoreProperty({ node, stored }: StoredBlock, ident: string): BlockOperation[] {
  const entry = node.properties.find(({ info }) => info.ident === ident);
  const uuid = node.uuid as string;
  return entry ? valuesOf(entry, stored).map((value) => ({ kind: 'set-property', uuid, ident, value })) : [];
}

/** Every property except the status, which only a task has. */
export function restoreProperties(block: StoredBlock): BlockOperation[] {
  return block.node.properties.flatMap(({ info }) =>
    info.ident === STATUS_IDENT ? [] : restoreProperty(block, info.ident),
  );
}

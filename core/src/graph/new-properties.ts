import type { GraphPort } from '../contracts/graph-port.ts';
import { chainOf } from './graph-entities.ts';
import type { GNode, PropertyInfo } from './graph-entities.ts';

type PropertyPort = Pick<GraphPort<GNode, PropertyInfo>, 'properties' | 'refreshProperties' | 'dropPropertyCache'>;

/**
 * The list of properties is kept for a minute, and a property that it lacks is missing from what is read. The text of
 * a value is a block that names its property, so such a block shows that the list is old. That matters for the rules
 * that the AI follows: the first one in a graph makes a property. True when the list had to be loaded again.
 */
export async function findsNewProperty(reader: PropertyPort, nodes: readonly GNode[]): Promise<boolean> {
  const named = nodes.flatMap(({ createdFromProperty }) => createdFromProperty ?? []);
  if (named.length === 0) return false;

  const known = new Set([...(await reader.properties()).values()].map(({ id }) => id));
  if (named.every((id) => known.has(id))) return false;

  if (!reader.refreshProperties) reader.dropPropertyCache();

  const current = await (reader.refreshProperties?.() ?? reader.properties());
  return [...current.values()].some(({ id }) => !known.has(id));
}

/** The nodes with every property that they have, also one that was made a moment ago. */
export async function readWithNewProperties(reader: PropertyPort, read: () => Promise<GNode[]>): Promise<GNode[]> {
  const nodes = await read();
  const isOld = await findsNewProperty(
    reader,
    nodes.flatMap((node) => [node, ...chainOf(node)]),
  );
  return isOld ? read() : nodes;
}

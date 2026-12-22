import type { GNode } from '../../../../core/src/graph/graph-entities.ts';
import type { SdkGraphPort } from '../sdk-graph/index.ts';

/**
 * The found blocks and their direct children. The index embeds a block together with its children, so what
 * made it match can be in one of them; without them the model would get a question without its answer.
 */
export async function withDirectChildren(
  graph: Pick<SdkGraphPort, 'childIds' | 'byIds'>,
  found: readonly GNode[],
): Promise<GNode[]> {
  const foundIds = new Set(found.map(({ id }) => id));
  const childIds = await graph.childIds([...foundIds], 'blocks');
  return [...found, ...(await graph.byIds(childIds.filter((id) => !foundIds.has(id))))];
}

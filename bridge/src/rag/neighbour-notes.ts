import { compareByOrder } from '../../../core/src/graph/block-order.ts';
import { chainOf, isPage } from '../../../core/src/graph/graph-entities.ts';
import type { GNode, Ref } from '../../../core/src/graph/graph-entities.ts';
import { LINE_BREAK } from '../../../core/src/shared/text-patterns.ts';
import {
  clipText,
  hiddenRefTargets,
  statusNote,
  textOf,
  titleOf,
} from '../../../core/src/tools/graph-read-rendering.ts';
import type { GraphReadCollector, GraphReadSession } from '../../../core/src/tools/graph-read-rendering.ts';

/** On each side. A short block often makes sense only with the line before or after it. */
const NEIGHBOURS_PER_SIDE = 2;
const MAX_NEIGHBOUR_CHARS = 300;

const TEXT = {
  heading: 'Next to it, under the same parent:',
  before: (text: string) => `- before: ${text}`,
  after: (text: string) => `- after: ${text}`,
  moreInBlock: (uuid: string) => `If more of this seems useful, read the parent block with get_block [id:${uuid}].`,
  moreOnPage: (title: string) => `If more of this seems useful, read the page with get_page "${title}".`,
} as const;

/** A found block and the other blocks under its parent that the search may show. */
export type FoundBlock = { block: GNode; siblings: readonly GNode[] };
export type NeighbourNotes = { text: string; uuids: string[] };

type Sides = { block: GNode; before: GNode[]; after: GNode[]; parent: GNode | undefined };

function sidesOf(collector: GraphReadCollector, { block, siblings }: FoundBlock): Sides {
  const visible = siblings
    .filter((node) => node.uuid && node.createdFromProperty === null && node.title.trim() !== '')
    .filter((node) => collector.canOpen(node, chainOf(node)))
    .sort(compareByOrder);
  const [parent] = chainOf(block);
  return {
    block,
    before: visible.filter((node) => compareByOrder(node, block) < 0).slice(-NEIGHBOURS_PER_SIDE),
    after: visible.filter((node) => compareByOrder(node, block) > 0).slice(0, NEIGHBOURS_PER_SIDE),
    parent: parent && collector.canOpen(parent, chainOf(parent)) ? parent : undefined,
  };
}

function moreLine(parent: GNode | undefined, hiddenRefs: Map<number, Ref>): string[] {
  if (!parent?.uuid) return [];

  return [isPage(parent) ? TEXT.moreOnPage(titleOf(parent, hiddenRefs)) : TEXT.moreInBlock(parent.uuid)];
}

/**
 * Prepares the blocks right before and after each found one, as this reader may see them. All links in them are
 * looked up at once. The returned function writes one block's neighbours without those that `shown` already has.
 */
export async function neighbourWriter(
  { dependencies, collector }: GraphReadSession,
  found: readonly FoundBlock[],
): Promise<(uuid: string, shown: ReadonlySet<string>) => NeighbourNotes | null> {
  const sides = new Map(found.map((each) => [each.block.uuid?.toLowerCase(), sidesOf(collector, each)]));
  const nodes = [...sides.values()].flatMap(({ before, after, parent }) => [
    ...before,
    ...after,
    ...(parent ? [parent] : []),
  ]);
  const hiddenRefs = nodes.length > 0 ? await hiddenRefTargets(dependencies, collector, nodes) : new Map<number, Ref>();
  const lineOf = (node: GNode): string =>
    `${clipText(textOf(node, hiddenRefs).replace(LINE_BREAK, ' '), MAX_NEIGHBOUR_CHARS)}${statusNote(node)}`;

  return (uuid, shown) => {
    const { before = [], after = [], parent } = sides.get(uuid) ?? {};
    const isNew = (node: GNode): boolean => !shown.has(node.uuid?.toLowerCase() ?? '');
    const [newBefore, newAfter] = [before.filter(isNew), after.filter(isNew)];
    if (newBefore.length + newAfter.length === 0) return null;

    const lines = [
      TEXT.heading,
      ...newBefore.map((node) => TEXT.before(lineOf(node))),
      ...newAfter.map((node) => TEXT.after(lineOf(node))),
      ...moreLine(parent, hiddenRefs),
    ];
    return {
      text: lines.join('\n'),
      uuids: [...newBefore, ...newAfter].flatMap((node) => node.uuid?.toLowerCase() ?? []),
    };
  };
}

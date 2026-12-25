import { chainOf, isPage } from '../graph/graph-entities.ts';
import type { GNode } from '../graph/graph-entities.ts';
import { journalDayAt } from '../shared/journal-day.ts';

type CanReadPage = (page: GNode) => boolean;

/**
 * The day a note belongs to: that of its journal page, else the day it was written. A tag can permit one block of a
 * hidden journal page, and its place among the others must not tell which day that page is.
 */
function dayOf(node: GNode, canReadPage: CanReadPage): number {
  const page = isPage(node) ? node : chainOf(node).at(-1);
  if (page?.journalDay && canReadPage(page)) return page.journalDay;

  return node.createdAt === null ? 0 : journalDayAt(node.createdAt);
}

/** What was written last comes first, so a short list still has the latest state and the corrections. */
export function newestFirst(nodes: readonly GNode[], canReadPage: CanReadPage): GNode[] {
  return nodes
    .map((node) => ({ node, day: dayOf(node, canReadPage), written: node.createdAt ?? 0 }))
    .sort((first, second) => second.day - first.day || second.written - first.written || second.node.id - first.node.id)
    .map(({ node }) => node);
}

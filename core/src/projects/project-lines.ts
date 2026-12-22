import { AI_PAGES } from '../contracts/chat-memory.ts';
import { isProjectHeading, PROJECT_HEADING } from '../contracts/projects.ts';
import { chainOf, isPage } from '../graph/graph-entities.ts';
import type { GNode } from '../graph/graph-entities.ts';
import { blockName, NOTHING_HIDDEN } from '../tools/block-text.ts';
import type { ReadToolDeps } from '../tools/graph-read-contracts.ts';
import { buildTree, visibleOutline } from '../tools/graph-read-rendering.ts';
import type { GraphReadCollector, OutlineItem } from '../tools/graph-read-rendering.ts';

/** Single lines on other pages that link to a project, such as "Visited [[Garden]]" in a journal. */

/** Lists of links. A line in one of these names another project without being about it. */
const LINK_LISTS = [
  PROJECT_HEADING.pages,
  PROJECT_HEADING.subprojects,
  PROJECT_HEADING.meetings,
  PROJECT_HEADING.documents,
];

/** A tag that says what a line is, in lower case, and the heading it would stand under on the project's page. */
const HEADING_BY_TAG: ReadonlyMap<string, string> = new Map([
  ['decision', PROJECT_HEADING.decisions],
  ['question', PROJECT_HEADING.openQuestions],
  ['experiment', PROJECT_HEADING.experiments],
]);

function isInLinkList(blocks: readonly GNode[], isOnProjectPage: boolean): boolean {
  if (!isOnProjectPage) return false;

  return blocks.some((block) =>
    LINK_LISTS.some((heading) => isProjectHeading(blockName(block, NOTHING_HIDDEN), heading)),
  );
}

/** Whether a line that links to a project belongs to it, as far as this reader may see it. */
export function isProjectLine(
  line: GNode,
  { projectIds, collector }: { projectIds: ReadonlySet<number>; collector: GraphReadCollector },
): boolean {
  if (isPage(line) || line.createdFromProperty !== null) return false;

  const chain = chainOf(line);
  const page = chain.at(-1);
  if (!page || AI_PAGES.some((title) => title.toLowerCase() === page.title.toLowerCase())) return false;

  return !isInLinkList([line, ...chain], projectIds.has(page.id)) && collector.isVisible(line, chain);
}

/** A tagged line with what is under it, and the heading it belongs to. */
export type TaggedEntry = { heading: string; items: OutlineItem[] };

function headingFor({ tags }: GNode): string | null {
  for (const { title } of tags) {
    const heading = HEADING_BY_TAG.get(title.toLowerCase());
    if (heading !== undefined) return heading;
  }

  return null;
}

/** Decisions, questions and experiments that were written elsewhere, such as in a meeting's journal day. */
export async function taggedEntries(
  { reader }: Pick<ReadToolDeps, 'reader'>,
  { page, projectIds, collector }: { page: GNode; projectIds: ReadonlySet<number>; collector: GraphReadCollector },
): Promise<TaggedEntry[]> {
  const links = await reader.backlinks(page.id, Number.MAX_SAFE_INTEGER);
  const lines = links.filter((line) => line.pageId !== page.id && isProjectLine(line, { projectIds, collector }));
  const entries = lines.flatMap((line) => {
    const heading = headingFor(line);
    return heading === null ? [] : [{ heading, line }];
  });

  return Promise.all(
    entries.map(async ({ heading, line }) => {
      const blocks = await reader.childBlocks([line.id]);
      const root = { id: line.id, chain: [line, ...chainOf(line)], maxDepth: 1 };
      const facts = visibleOutline(buildTree(line, blocks), root, collector);
      return { heading, items: [{ node: line, depth: 0 }, ...facts.map(({ node }) => ({ node, depth: 1 }))] };
    }),
  );
}

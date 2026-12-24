import { GOALS_HEADINGS, GOALS_PAGE } from '../contracts/goals.ts';
import type { GNode } from '../graph/graph-entities.ts';
import type { PageReader } from '../graph/whole-pages.ts';
import type { Locality } from '../policy/privacy-policy.ts';
import { blockName, outlineText } from '../tools/block-text.ts';
import type { HiddenReferences } from '../tools/block-text.ts';
import type { ReadToolDeps } from '../tools/graph-read-contracts.ts';
import { guardedRead } from '../tools/graph-read-guard.ts';
import { buildTree, GraphReadCollector, hiddenRefTargets, visibleOutline } from '../tools/graph-read-rendering.ts';
import type { OutlineItem } from '../tools/graph-read-rendering.ts';
import { MORE_ON_PAGE, NO_GOALS } from './goals-constants.ts';

export type GoalsPageReader = Pick<PageReader, 'pageByTitle' | 'pageBlocks'>;
export type GoalsDependencies = ReadToolDeps & { goalsPage: GoalsPageReader };
export type GoalsRequest = { locality: Locality; maxChars: number };
export type GoalsText = {
  /** The page as one model may read it, not yet checked for banned words. Empty when it says nothing. */
  text: string;
  sentUuids: string[];
  hiddenCount: number;
};

const STARTER_HEADINGS: ReadonlySet<string> = new Set(GOALS_HEADINGS.map((heading) => heading.toLowerCase()));

type Line = { node: GNode; text: string };

function isEmptyHeading({ node, depth }: OutlineItem, following: OutlineItem | undefined): boolean {
  if (depth > 0 || (following && following.depth > 0)) return false;

  return STARTER_HEADINGS.has(blockName(node, new Map()).toLowerCase());
}

function linesOf(items: readonly OutlineItem[], hidden: HiddenReferences): Line[] {
  return items
    .filter((item, index) => !isEmptyHeading(item, items[index + 1]))
    .map((item) => ({ node: item.node, text: outlineText(item, hidden) }))
    .filter(({ text }) => text.replace('-', '').trim() !== '');
}

/** Whole lines only: half a goal can say the opposite. */
function linesThatFit(lines: readonly Line[], maxChars: number): Line[] {
  let used = 0;
  const end = lines.findIndex(({ text }) => (used += text.length + 1) > maxChars);
  return end === -1 ? [...lines] : lines.slice(0, end);
}

/** Reads the goals page again for each message: a goal marked private a moment ago must be missing from the next one. */
export function readGoals(dependencies: GoalsDependencies, { locality, maxChars }: GoalsRequest): Promise<GoalsText> {
  return guardedRead(dependencies, async () => {
    const page = await dependencies.goalsPage.pageByTitle(GOALS_PAGE);
    if (!page) return NO_GOALS;

    const tree = buildTree(page, await dependencies.goalsPage.pageBlocks(page.id));
    const collector = new GraphReadCollector(dependencies.policy, locality);
    if (!collector.isVisible(page, [])) return { ...NO_GOALS, hiddenCount: 1 };

    const items = visibleOutline(tree, { id: page.id, chain: [page], maxDepth: Number.POSITIVE_INFINITY }, collector);
    const hidden = await hiddenRefTargets(
      dependencies,
      collector,
      items.map(({ node }) => node),
    );
    const lines = linesOf(items, hidden);
    const shown = linesThatFit(lines, maxChars);
    const rest = shown.length < lines.length ? [MORE_ON_PAGE] : [];
    return {
      text: [...shown.map(({ text }) => text), ...rest].join('\n'),
      sentUuids: shown.flatMap(({ node }) => (node.uuid ? [node.uuid] : [])),
      hiddenCount: collector.hidden,
    };
  });
}

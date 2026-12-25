import { JOURNAL_SUMMARIES_PAGE } from '../contracts/journal-summaries.ts';
import type { ToolDef } from '../contracts/tool.ts';
import { parseDay } from '../graph/graph-properties.ts';
import type { GNode } from '../graph/graph-entities.ts';
import { withoutNumberedSources } from '../graph/numbered-sources.ts';
import type { ReadToolDeps } from '../tools/graph-read-contracts.ts';
import { buildTree, titleOf, hiddenRefTargets, nodeIdTag, visibleOutline } from '../tools/graph-read-rendering.ts';
import type { OutlineItem } from '../tools/graph-read-rendering.ts';
import { readRun } from '../tools/graph-read-request.ts';
import type { ReadRequest } from '../tools/graph-read-request.ts';
import { objectInput } from '../tools/input-schema.ts';
import { argString, ToolInputError } from '../tools/tool-contracts.ts';
import { journalWeek, periodKeyOf } from './journal-periods.ts';
import type { SummaryLevel } from './journal-periods.ts';

export const JOURNAL_SUMMARIES = 'journal_summaries';
const LEVELS: readonly string[] = ['weeks', 'months'];
const LEVEL_DEPTH = 1;
const TEXT = {
  none: 'The journal has no summaries yet. The user can have them written: gear menu, Journal summaries. Search the journal instead.',
  noneInPeriod: 'There are no summaries for this period. Search the journal instead.',
  source: `Summaries from the page "${JOURNAL_SUMMARIES_PAGE}", newest first. They leave things out: open the days for details, and cite a line by its id.`,
} as const;

type Wanted = { from: string; to: string; level: SummaryLevel };
type Section = { level: SummaryLevel; key: string };

/** The keys of the first and last period. Dates of any week or month compare as text. */
function boundary(args: Record<string, unknown>, name: 'from' | 'to', level: SummaryLevel): string | null {
  const value = argString(args, name, { required: false, max: 10 });
  if (value === undefined || value === '') return null;

  const day = parseDay(value);
  if (day === null) throw new ToolInputError(`"${name}" must be a real date in YYYY-MM-DD format`);

  const week = journalWeek(day);
  return week[level].key;
}

function readWanted({ args }: ReadRequest): Wanted {
  const detail = argString(args, 'detail', { required: false, max: 10 }) ?? 'months';
  if (!LEVELS.includes(detail)) throw new ToolInputError('"detail" must be weeks or months');

  const level: SummaryLevel = detail === 'weeks' ? 'week' : 'month';
  return { level, from: boundary(args, 'from', level) ?? '', to: boundary(args, 'to', level) ?? '\uFFFF' };
}

/** Each line with the period it is about. What isn't a week belongs to the month, wherever it stands in it. */
function withSections(items: readonly OutlineItem[]): { item: OutlineItem; section: Section | null }[] {
  let section: Section | null = null;
  let month: Section | null = null;

  return items.map((item) => {
    const period = periodKeyOf(item.node.title);
    if (period?.level === 'month') month = period;
    if (period) section = period;
    else if (item.depth === LEVEL_DEPTH) section = month;

    return { item, section };
  });
}

/** Lines of the wanted periods. In a month, its own lines come from "The month in short", and the weeks apart. */
function wantedItems(items: readonly OutlineItem[], { level, from, to }: Wanted): OutlineItem[] {
  return withSections(items).flatMap(({ item, section }) =>
    section?.level === level && section.key >= from && section.key <= to ? [item] : [],
  );
}

function isTitle({ title }: GNode): boolean {
  return periodKeyOf(title) !== null;
}

async function readSummaries(request: ReadRequest): Promise<ReturnType<typeof request.collector.output>> {
  const { dependencies, collector } = request;
  const wanted = readWanted(request);
  const page = await dependencies.reader.pageByTitle(JOURNAL_SUMMARIES_PAGE);
  if (!page || !collector.canOpen(page, [])) return collector.output(TEXT.none);

  const tree = buildTree(page, await dependencies.reader.pageBlocksWithChains(page.id));
  const reading = collector.part();
  const items = visibleOutline(tree, { id: page.id, chain: [page], maxDepth: Infinity }, reading);
  const shown = wantedItems(items, wanted).filter(({ node, depth }) => isTitle(node) || depth > LEVEL_DEPTH);
  if (!shown.some(({ node }) => !isTitle(node))) return collector.output(TEXT.noneInPeriod);

  collector.markHidden(reading.hidden);
  const nodes = shown.map(({ node }) => ({ ...node, title: withoutNumberedSources(node.title) }));
  const hidden = await hiddenRefTargets(dependencies, collector, nodes);
  const lines = nodes.map((node) => {
    collector.markSent(node);
    return isTitle(node) ? titleOf(node, hidden) : `- ${titleOf(node, hidden)}${nodeIdTag(node)}`;
  });
  return collector.output([TEXT.source, ...lines].join('\n'));
}

export function journalSummariesTool(dependencies: ReadToolDeps): ToolDef {
  return {
    name: JOURNAL_SUMMARIES,
    kind: 'read',
    description:
      'Read the short summaries of finished weeks and months of the journal. Use it after the first searches when a ' +
      'question covers many weeks or years, such as "what did I work on this spring": first the months, then the weeks ' +
      'that matter, then the days themselves, because summaries leave things out.',
    inputSchema: objectInput({
      from: { type: 'string', description: 'First day, YYYY-MM-DD. Default: the beginning' },
      to: { type: 'string', description: 'Last day, YYYY-MM-DD. Default: now' },
      detail: { type: 'string', enum: [...LEVELS], description: 'Summaries of weeks or of months (default months)' },
    }),
    label: ({ detail }) => `reading the summaries of your journal's ${detail === 'weeks' ? 'weeks' : 'months'}`,
    run: readRun(dependencies, readSummaries),
  };
}

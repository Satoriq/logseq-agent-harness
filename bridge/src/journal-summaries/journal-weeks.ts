import type { PageBatchPort } from '../../../core/src/contracts/graph-port.ts';
import { chainOf, isPage } from '../../../core/src/graph/graph-entities.ts';
import type { GNode } from '../../../core/src/graph/graph-entities.ts';
import { isOver, journalWeek } from '../../../core/src/journal/journal-periods.ts';
import type { JournalWeek } from '../../../core/src/journal/journal-periods.ts';
import { buildTree, GraphReadCollector, visibleOutline } from '../../../core/src/tools/graph-read-rendering.ts';
import type { Note, NoteDeps } from '../investigations/note-list.ts';
import type { Locality } from '../policy/privacy-policy/index.ts';
import { fingerprint } from '../tools/graph-write-tools/import-ledger.ts';

/** Journal days in one read of the graph. */
const DAYS_AT_ONCE = 60;
/** Every day of a journal that is kept for longer than a life. */
const MAX_DAYS = 50_000;

type JournalLine = { uuid: string; day: number; length: number };
/** One week with the lines that a model may see, oldest first. */
export type WeekNotes = JournalWeek & { lines: JournalLine[]; characters: number; fingerprint: string };
export type JournalDeps = NoteDeps & { pages: Pick<PageBatchPort<GNode>, 'blocksOnPages'> };
export type JournalSelection = { today: number; after: string | null; locality: Locality };

function chunks<T>(items: readonly T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  );
}

async function daysOf(
  { reader }: JournalDeps,
  { today, after }: JournalSelection,
  collector: GraphReadCollector,
): Promise<GNode[]> {
  const ids = await reader.listPages({ journalOnly: true, limit: MAX_DAYS });
  const pages: GNode[] = [];
  for (const some of chunks(ids, DAYS_AT_ONCE)) pages.push(...(await reader.byIds(some)));

  return pages.filter((page) => {
    if (!isPage(page) || page.journalDay === null || !collector.isVisible(page, chainOf(page))) return false;

    const week = journalWeek(page.journalDay);
    return isOver(week, today) && (after === null || week.month.key > after);
  });
}

function visibleLines(page: GNode, blocks: readonly GNode[], collector: GraphReadCollector) {
  const tree = buildTree(
    page,
    blocks.filter(({ pageId }) => pageId === page.id),
  );
  const outline = visibleOutline(tree, { id: page.id, chain: [page], maxDepth: Infinity }, collector);
  return outline.flatMap(({ node }) =>
    node.uuid === null || node.title.trim() === '' ? [] : [{ uuid: node.uuid.toLowerCase(), title: node.title }],
  );
}

/** The finished weeks that have notes this model may see, newest first. */
export async function journalWeeks(dependencies: JournalDeps, selection: JournalSelection): Promise<WeekNotes[]> {
  const collector = new GraphReadCollector(dependencies.policy, selection.locality);
  const days = await daysOf(dependencies, selection, collector);
  days.sort((first, second) => (first.journalDay ?? 0) - (second.journalDay ?? 0));
  const weeks = new Map<string, { period: JournalWeek; titles: string[]; lines: JournalLine[] }>();

  for (const some of chunks(days, DAYS_AT_ONCE)) {
    const blocks = await dependencies.pages.blocksOnPages(some.map(({ id }) => id));

    for (const page of some) {
      const day = page.journalDay as number;
      const period = journalWeek(day);
      const entry = weeks.get(period.week.key) ?? { period, titles: [], lines: [] };
      weeks.set(period.week.key, entry);

      for (const { uuid, title } of visibleLines(page, blocks, collector)) {
        entry.titles.push(title);
        entry.lines.push({ uuid, day, length: title.length });
      }
    }
  }

  return [...weeks.values()]
    .filter(({ lines }) => lines.length > 0)
    .map(({ period, titles, lines }) => ({
      ...{ ...period, lines },
      characters: titles.join('').length,
      fingerprint: fingerprint(JSON.stringify([lines.map(({ uuid }) => uuid), titles])),
    }))
    .toReversed();
}

/** The lines in parts that fit into one question each, as one note for each day. */
export function weekParts({ lines }: WeekNotes, maxCharacters: number): Note[][] {
  const parts: JournalLine[][] = [];
  let characters = 0;

  for (const line of lines) {
    const isFull = parts.length === 0 || characters + line.length > maxCharacters;
    if (isFull) parts.push([]);

    characters = isFull ? line.length : characters + line.length;
    parts.at(-1)?.push(line);
  }

  return parts.map((part) =>
    [...Map.groupBy(part, ({ day }) => day)].map(([day, ofDay]) => ({
      ...{ key: String(day), words: '', length: ofDay.reduce((sum, { length }) => sum + length, 0) },
      uuids: ofDay.map(({ uuid }) => uuid),
    })),
  );
}

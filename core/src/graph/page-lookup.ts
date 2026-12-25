import type { GraphPort, PageBatchPort } from '../contracts/graph-port.ts';
import type { GNode, PropertyInfo } from './graph-entities.ts';
import { parseDay } from './graph-properties.ts';
import { journalDayAt } from '../shared/journal-day.ts';

type JournalFinder = Pick<GraphPort<GNode, PropertyInfo>, 'journalByDay'>;
type PageFinder = JournalFinder & Pick<GraphPort<GNode, PropertyInfo>, 'pageByTitle'>;
type PagesFinder = JournalFinder & Pick<PageBatchPort<GNode>, 'pagesByTitles'>;
/** Whether the asker may read this page, or change it. A page that fails counts as missing. */
type PageCheck = (page: GNode) => boolean;

/** Days that a model may name by word. The small models inside Logseq are never told today's date. */
const DAY_WORDS: ReadonlyMap<string, number> = new Map([
  ['yesterday', -1],
  ['today', 0],
  ['tomorrow', 1],
]);

function dayNamed(name: string): number | null {
  const daysFromToday = DAY_WORDS.get(name.trim().toLowerCase());
  if (daysFromToday === undefined) return parseDay(name);

  const date = new Date();
  date.setDate(date.getDate() + daysFromToday);
  return journalDayAt(date.getTime());
}

/** The journal page of a day such as 2026-12-27 or "today". Its title can't be guessed: it follows the user's date format. */
async function journalOf(reader: JournalFinder, name: string): Promise<GNode | null> {
  const day = dayNamed(name);
  return day === null ? null : reader.journalByDay(day);
}

/**
 * A page by its title, or a journal page by its day. A page that has the day as its own title comes first. A hidden
 * page with that title must not hide the journal: a missing journal would tell the asker that such a page exists.
 */
export async function pageByTitleOrDay(reader: PageFinder, name: string, canUse: PageCheck): Promise<GNode | null> {
  const titled = await reader.pageByTitle(name);
  if (titled && canUse(titled)) return titled;

  const journal = await journalOf(reader, name);
  return journal && canUse(journal) ? journal : null;
}

/** The same for several names, with one query for the titles. */
export async function pagesByTitlesOrDays(
  reader: PagesFinder,
  names: readonly string[],
  canUse: PageCheck,
): Promise<Map<string, GNode>> {
  const titled = (await reader.pagesByTitles(names)).filter(canUse);
  const byTitle = new Map(titled.map((page) => [page.title.toLowerCase(), page]));
  const pages = await Promise.all(
    names.map(async (name) => byTitle.get(name.toLowerCase()) ?? (await journalOf(reader, name))),
  );
  return new Map(
    names.flatMap((name, index) => {
      const page = pages[index];
      return page && canUse(page) ? [[name, page] as const] : [];
    }),
  );
}

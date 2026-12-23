import { formatJournalDay } from '../../../core/src/graph/graph-entities.ts';
import { compareText } from '../../../core/src/graph/block-order.ts';
import { readFiniteNumber, readList, readRecord, readText } from '../../../core/src/shared/field-readers.ts';
import type { Data } from '../../../core/src/shared/field-readers.ts';
import { joinValues, sortProperties } from './graph-state.ts';
import type { GraphState, StateBlock, StatePage } from './graph-state.ts';
import type { LogseqRoot } from './logseq-root.ts';
import { AI_TAG, CHECKED, PRACTICE_GRAPH, TASK_PROPERTY, UNCHECKED } from './practice-constants.ts';
import type { Properties } from './practice-notes.ts';

/** Reads a running graph into the same form as the notes, so that the two can be compared. */

const BLOCKS_QUERY = '[:find (pull ?block [*]) :where [?block :block/page]]';
const PAGES_QUERY = `[:find (pull ?page [*])
  :where [?page :block/name] (not [?page :logseq.property/built-in? true]) (not [?page :logseq.property/deleted-at])]`;
/** Properties, tags and the choices of a property, such as "Done". */
const NAMES_QUERY = '[:find ?id ?ident ?title :where [?id :db/ident ?ident] [?id :block/title ?title]]';

const PAGE_CLASSES = new Set(['logseq.class/Page', 'logseq.class/Journal']);
/** Tags that Logseq sets by itself. A task is known by its status. */
const OWN_CLASS = 'logseq.class/';
const USER_PROPERTY = /^(?:user\.property|plugin\.property\.[^/]+)\//u;
const LOGSEQ_PROPERTIES: ReadonlyMap<string, string> = new Map(
  Object.values(TASK_PROPERTY).map((name) => [`logseq.property/${name}`, name]),
);
const DAY_CHARS = 10;
const TIME_END = 16;
const MIDNIGHT = '00:00';
const MS_PER_MINUTE = 60_000;

type Name = { ident: string; title: string };
/** Everything that a reference in a row can lead to, by its number in the graph. */
type Lookup = { names: ReadonlyMap<number, Name>; rows: ReadonlyMap<number, Data> };

const readPlain = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';

const idOf = (value: unknown): number => readFiniteNumber(readRecord(value)['db/id']) ?? 0;

/** "2026-05-20", or "2026-05-20 14:00" when the time is not midnight. */
function localTime(milliseconds: number): string {
  const local = new Date(milliseconds - new Date(milliseconds).getTimezoneOffset() * MS_PER_MINUTE).toISOString();
  const time = local.slice(DAY_CHARS + 1, TIME_END);
  return time === MIDNIGHT ? local.slice(0, DAY_CHARS) : `${local.slice(0, DAY_CHARS)} ${time}`;
}

function linkedValue(id: number, { names, rows }: Lookup): string {
  const row = rows.get(id) ?? {};
  const day = readFiniteNumber(row['block/journal-day']);
  if (day !== undefined) return formatJournalDay(day);

  return names.get(id)?.title ?? readText(row['block/title']) ?? readPlain(row['logseq.property/value']);
}

function valueText(value: unknown, lookup: Lookup): string {
  if (Array.isArray(value)) return joinValues(value.map((entry) => valueText(entry, lookup)));
  if (typeof value === 'boolean') return value ? CHECKED : UNCHECKED;
  if (typeof value === 'object') return linkedValue(idOf(value), lookup);

  return readPlain(value);
}

function propertiesOf(row: Data, lookup: Lookup): Properties {
  const titles = new Map([...lookup.names.values()].map(({ ident, title }) => [ident, title]));
  return sortProperties(
    Object.fromEntries(
      Object.entries(row).flatMap(([ident, value]) => {
        const own = LOGSEQ_PROPERTIES.get(ident);
        if (own !== undefined) return [[own, typeof value === 'number' ? localTime(value) : valueText(value, lookup)]];

        return USER_PROPERTY.test(ident) ? [[titles.get(ident) ?? ident, valueText(value, lookup)]] : [];
      }),
    ),
  );
}

function tagsOf(row: Data, { names }: Lookup): Name[] {
  return readList(row['block/tags']).flatMap((tag) => names.get(idOf(tag)) ?? []);
}

const userTags = (tags: readonly Name[]): string[] =>
  tags
    .filter(({ ident, title }) => !ident.startsWith(OWN_CLASS) && title !== AI_TAG)
    .map(({ title }) => title)
    .sort();

function toPage(row: Data, lookup: Lookup): StatePage | null {
  const tags = tagsOf(row, lookup);
  if (!tags.some(({ ident }) => PAGE_CLASSES.has(ident))) return null;

  return {
    ...{ uuid: readPlain(row['block/uuid']), title: readPlain(row['block/title']) },
    ...{ tags: userTags(tags), properties: propertiesOf(row, lookup) },
  };
}

type PlacedBlock = { block: StateBlock; order: string };

function toBlock(row: Data, lookup: Lookup): PlacedBlock {
  const uuidOf = (id: number): string => readPlain(lookup.rows.get(id)?.['block/uuid']);
  const page = uuidOf(idOf(row['block/page']));
  const parent = uuidOf(idOf(row['block/parent']));
  const block = {
    ...{ uuid: readPlain(row['block/uuid']), page, parent: parent === page ? null : parent, position: 0 },
    ...{ text: readPlain(row['block/title']), tags: userTags(tagsOf(row, lookup)) },
    properties: propertiesOf(row, lookup),
  };
  return { block, order: readPlain(row['block/order']) };
}

/** Logseq keeps the order of blocks as texts between those of their neighbours. */
function withPositions(blocks: readonly PlacedBlock[]): StateBlock[] {
  const siblings = Map.groupBy(blocks, ({ block: { page, parent } }) => `${page}/${parent}`);
  return [...siblings.values()].flatMap((group) =>
    group
      .sort((first, second) => compareText(first.order, second.order))
      .map(({ block }, position) => ({ ...block, position })),
  );
}

const rowsOf = (answer: unknown): Data[] => readList(answer).map((row) => readRecord(readList(row)[0]));

export async function readLiveState(root: LogseqRoot): Promise<GraphState> {
  const [blockRows, pageRows, nameRows] = await Promise.all(
    [BLOCKS_QUERY, PAGES_QUERY, NAMES_QUERY].map((query) => root.query(PRACTICE_GRAPH, query)),
  );
  const [blocks, pages] = [rowsOf(blockRows), rowsOf(pageRows)];
  const lookup = {
    names: new Map(
      readList(nameRows).map((row) => {
        const [id, ident, title] = readList(row);
        return [Number(id), { ident: String(ident), title: String(title) }];
      }),
    ),
    rows: new Map([...blocks, ...pages].map((row) => [idOf(row), row])),
  };
  const statePages = new Map(pages.flatMap((row) => toPage(row, lookup) ?? []).map((page) => [page.uuid, page]));
  const ownBlocks = blocks
    .filter((row) => row['logseq.property/created-from-property'] === undefined)
    .map((row) => toBlock(row, lookup))
    .filter(({ block: { page } }) => statePages.has(page));
  return { pages: statePages, blocks: new Map(withPositions(ownBlocks).map((block) => [block.uuid, block])) };
}

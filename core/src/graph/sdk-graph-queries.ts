import type { WordPlace } from '../contracts/graph-port.ts';
import type { GNode, PropertyInfo } from './graph-entities-types.ts';
import { MAX_QUOTED_TEXT_CHARS } from '../shared/text-limits.ts';
import { isUuid } from '../shared/guards.ts';
import { isJournalDayInRange } from '../shared/journal-day.ts';
import { ASSET_TYPE_IDENT, GraphError } from './graph-query.ts';
import type { SdkGraphSchema } from './sdk-graph-types.ts';
import { sdkResultTupleCount } from './sdk-result-normalizer.ts';

/** Query limits, input validation and fixed Datalog builders for the SDK graph adapter. */

/**
 * The most result tuples a beta native read accepts. The tested DB host ignores Datalog
 * `:limit`; until it exposes a verified pagination contract, overflow fails closed rather than
 * silently treating an unbounded query as paginated.
 */
export const SDK_GRAPH_PAGE_SIZE = 500;
export const UUID_BATCH_SIZE = 100;

export type BoundedQuery = {
  source: string;
  maxResults: number;
};

/** The current Logseq DB schema stores visible entity text in `:block/title`. */
export const SDK_DB_SCHEMA_QUERY = '[:find (count ?e) :where [?e :block/title _]]';
/** Logseq OG uses `:block/original-name` plus `:block/content`; it needs its own adapter. */
export const SDK_LEGACY_SCHEMA_QUERY = '[:find (count ?e) :where [?e :block/original-name _]]';

export function asId(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) throw new GraphError('bad-id', 'invalid entity id');

  return value;
}

export function asDay(value: number): number {
  if (!isJournalDayInRange(value)) {
    throw new GraphError('bad-day', 'invalid journal day');
  }

  return value;
}

export function asCheckpoint(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) throw new GraphError('bad-time', 'invalid index checkpoint');

  return value;
}

function queryLimit(value: number): number {
  if (!Number.isSafeInteger(value) || value < 1) throw new GraphError('bad-limit', 'invalid result limit');

  return Math.min(value, SDK_GRAPH_PAGE_SIZE);
}

export function boundedQuery(source: string, limit: number): BoundedQuery {
  return { source, maxResults: queryLimit(limit) };
}

export function queryParts(query: string | BoundedQuery): BoundedQuery {
  return typeof query === 'string' ? { source: query, maxResults: SDK_GRAPH_PAGE_SIZE } : query;
}

export function assertResultLimit(result: unknown, maxResults: number): void {
  if (sdkResultTupleCount(result) > maxResults) {
    throw new GraphError('result-limit', 'Native graph read exceeded the beta response limit.');
  }
}

export function sdkQueryFailure(error: unknown): GraphError {
  const message = error instanceof Error && error.message.trim() !== '' ? error.message : 'Logseq DB query failed';
  return new GraphError('sdk', message);
}

export function unsupportedSchema(schema: Exclude<SdkGraphSchema, 'db'>): GraphError {
  return new GraphError(
    'unsupported-schema',
    schema === 'legacy'
      ? 'This Logseq build uses the legacy graph schema; native graph reads beta needs a dedicated legacy adapter.'
      : 'This Logseq graph does not expose the DB schema required by native graph reads beta.',
  );
}

export function uniqueIds(ids: readonly number[]): number[] {
  return [...new Set(ids.filter((id) => Number.isSafeInteger(id)))];
}

export function splitIntoChunks<T>(values: readonly T[], size: number): T[][] {
  const output: T[][] = [];
  for (let index = 0; index < values.length; index += size) output.push(values.slice(index, index + size));
  return output;
}

export function requireUuid(uuid: string): string {
  if (!isUuid(uuid)) throw new GraphError('bad-uuid', `not a UUID: ${uuid.slice(0, MAX_QUOTED_TEXT_CHARS)}`);

  return uuid.toLowerCase();
}

export function uuidLiteral(uuid: string): string {
  return `#uuid "${requireUuid(uuid)}"`;
}

/** A fixed Datalog disjunction whose only interpolations are validated UUID literals. */
export function uuidWhere(uuids: readonly string[]): string {
  return `(or ${uuids.map((uuid) => `[?e :block/uuid ${uuidLiteral(uuid)}]`).join(' ')})`;
}

export function namesFromOption(value: string | undefined): string[] {
  if (!value) return [];

  return [
    ...new Set(
      value
        .split(',')
        .map((item) => item.trim().toLowerCase())
        .filter((item) => item !== ''),
    ),
  ];
}

// Logseq's query engine passes a nested call on as plain data instead of running it, and an ident is a
// keyword, not text: each function gets its own step. Checked on Logseq DB 2.0.2, 2026-12-22.
export const PAGE_IDS_QUERY = '[:find ?p :where [?b :block/page ?p]]';
export const MAX_PAGE_ID_QUERY = '[:find (max ?p) :where [?b :block/page ?p]]';
export const MAX_PAGE_BLOCK_ID_QUERY = '[:find (max ?b) :in $ ?p :where [?b :block/page ?p]]';
export const PAGE_IDS_IN_RANGE_QUERY =
  '[:find ?p :in $ ?lower ?upper :where [?b :block/page ?p] [(> ?p ?lower)] [(<= ?p ?upper)]]';
export const PAGE_BLOCK_IDS_IN_RANGE_QUERY =
  '[:find ?b :in $ ?page ?lower ?upper :where [?b :block/page ?page] [(> ?b ?lower)] [(<= ?b ?upper)]]';
export const PAGES_WITH_ASSETS_QUERY = `[:find ?p :in $ [?type ...] :where [?b :${ASSET_TYPE_IDENT} ?type] [?b :block/page ?p]]`;
export const PAGES_WITH_CHANGED_BLOCKS_QUERY =
  '[:find ?p :in $ ?since :where [?b :block/page ?p] [?b :block/updated-at ?at] [(>= ?at ?since)]]';
export const CHANGED_ENTITIES_QUERY = '[:find ?e :in $ ?since :where [?e :block/updated-at ?at] [(>= ?at ?since)]]';
export const CHANGED_BLOCKS_WITH_TEXT_QUERY =
  '[:find (pull ?b [:block/uuid]) :in $ ?text ?since :where [?b :block/title ?t] [(clojure.string/includes? ?t ?text)] [?b :block/updated-at ?at] [(>= ?at ?since)]]';
export const SEARCH_BLOCKS_QUERY =
  '[:find ?b :in $ ?text :where [?b :block/title ?title] [(clojure.string/lower-case ?title) ?lowered] [(clojure.string/includes? ?lowered ?text)]]';
const MAX_WORD_ROWS = 20_000;
/**
 * Every word in one read of the graph: each query reads all blocks, so one query per word costs that many times more.
 * Its rows are only a number and a word, so it accepts far more of them than a read of whole blocks.
 *
 * A block's text holds only the UUID of a linked page, so names of pages are looked up apart. Tags and property values
 * are links as well, but don't stand in the text.
 */
export const BLOCKS_WITH_WORDS_QUERIES: Readonly<Record<WordPlace, BoundedQuery>> = {
  text: {
    source:
      '[:find ?b ?text :in $ [?text ...] :where [?b :block/title ?title] [(clojure.string/lower-case ?title) ?lowered] [(clojure.string/includes? ?lowered ?text)]]',
    maxResults: MAX_WORD_ROWS,
  },
  linkedNames: {
    source:
      '[:find ?b ?text :in $ [?text ...] :where [?p :block/name ?name] [(clojure.string/includes? ?name ?text)] [?b :block/refs ?p] [?b :block/page _] [?b :block/title ?title] [(clojure.string/includes? ?title "[[")]]',
    maxResults: MAX_WORD_ROWS,
  },
};
export const SEARCH_PAGES_QUERY =
  '[:find ?p :in $ ?text :where [?p :block/name ?name] [(clojure.string/includes? ?name ?text)]]';
export const SEARCH_TAGS_QUERY =
  '[:find ?tag :in $ ?text :where [?tag :db/ident ?ident] [(str ?ident) ?name] [(clojure.string/includes? ?name "class/")] [?tag :block/title ?title] [(clojure.string/lower-case ?title) ?lowered] [(clojure.string/includes? ?lowered ?text)]]';
export const LIST_TAGS_QUERY =
  '[:find ?tag :where [?tag :db/ident ?ident] [(str ?ident) ?name] [(clojure.string/includes? ?name "class/")]]';
export const TASKS_WITH_STATUS_QUERY =
  '[:find ?b :in $ ?status :where [?b :logseq.property/status ?state] [?state :block/title ?title] [(clojure.string/lower-case ?title) ?lowered] [(= ?lowered ?status)]]';

/** The same search for its highest id, and limited to a range of ids. */
export function rangedSearch(source: string): { highestId: string; inRange: string } {
  const variable = source.split(' ')[1];
  const withRange = source
    .slice(0, -1)
    .replace(':where', source.includes(':in ') ? '?lower ?upper :where' : ':in $ ?lower ?upper :where');
  return {
    highestId: source.replace(`:find ${variable} `, `:find (max ${variable}) `),
    inRange: `${withRange} [(> ${variable} ?lower)] [(<= ${variable} ?upper)]]`,
  };
}

/** True when a range read was too large and can still be split in two. */
function canSplitRange(error: unknown, lowerExclusive: number, upperInclusive: number): boolean {
  return error instanceof GraphError && error.code === 'result-limit' && upperInclusive > lowerExclusive + 1;
}

/**
 * The DB host currently ignores Datalog's :limit. Rather than declaring a
 * graph with >500 results unsupported, split a numeric entity-id range until
 * every individual query is inside the existing response safety cap.
 */
export async function completeIdsInRanges(
  maxId: number,
  idsForRange: (lowerExclusive: number, upperInclusive: number) => Promise<number[]>,
): Promise<number[]> {
  if (!Number.isSafeInteger(maxId) || maxId < 0) return [];

  const output = new Set<number>();

  const visit = async (lowerExclusive: number, upperInclusive: number): Promise<void> => {
    try {
      for (const id of await idsForRange(lowerExclusive, upperInclusive)) output.add(id);
    } catch (error) {
      if (!canSplitRange(error, lowerExclusive, upperInclusive)) throw error;

      const middle = lowerExclusive + Math.floor((upperInclusive - lowerExclusive) / 2);
      await visit(lowerExclusive, middle);
      await visit(middle, upperInclusive);
    }
  };

  await visit(-1, maxId);
  return [...output].sort((first, second) => first - second);
}

/** The ident of each property by its title, null for one that the graph doesn't have. */
export function identsOf(props: ReadonlyMap<string, PropertyInfo>, titles: readonly string[]): (string | null)[] {
  return titles.map((title) => [...props.values()].find((info) => info.title.toLowerCase() === title)?.ident ?? null);
}

/** IDs and property idents come from the graph or strict local parsing, never raw model text. */
export function nodesWithQuery(tagIds: readonly number[], propertyIdents: readonly string[]): string {
  const clauses = [
    '[?e :block/title _]',
    ...tagIds.map((id) => `[?e :block/tags ${id}]`),
    ...propertyIdents.map((ident) => `[?e :${ident} _]`),
  ];
  return `[:find ?e :where ${clauses.join(' ')}]`;
}

/** In the order they were asked for. */
export function inOrder<Key>(nodes: GNode[], keys: readonly Key[], keyOf: (node: GNode) => Key | undefined): GNode[] {
  const rank = new Map<Key | undefined, number>(keys.map((key, index) => [key, index]));
  return nodes.sort((first, second) => (rank.get(keyOf(first)) ?? 0) - (rank.get(keyOf(second)) ?? 0));
}

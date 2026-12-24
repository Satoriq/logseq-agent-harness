import type { ChildKind, GraphPort, WordPlace } from '../contracts/graph-port.ts';
import { isUuid } from '../shared/guards.ts';
import {
  CHILD_QUERIES,
  CREATED_BLOCKS_QUERY,
  GraphError,
  PROPERTIES_QUERY,
  nodePullPattern,
  propertyInfo,
} from './graph-query.ts';
import { sdkResultIds, sdkResultIdsByText, sdkResultRows } from './sdk-result-normalizer.ts';
import { toNode } from './graph-entities.ts';
import { plainReads, withSources } from './quoted-sources.ts';
import type { GNode, PropertyInfo } from './graph-entities.ts';
import {
  SDK_DB_SCHEMA_QUERY,
  SDK_GRAPH_PAGE_SIZE,
  SDK_LEGACY_SCHEMA_QUERY,
  UUID_BATCH_SIZE,
  asCheckpoint,
  asDay,
  asId,
  assertResultLimit,
  boundedQuery,
  completeIdsInRanges,
  identsOf,
  inOrder,
  namesFromOption,
  nodesWithQuery,
  queryParts,
  rangedSearch,
  requireUuid,
  sdkQueryFailure,
  splitIntoChunks,
  uniqueIds,
  unsupportedSchema,
  uuidWhere,
  PAGE_IDS_QUERY,
  MAX_PAGE_ID_QUERY,
  MAX_PAGE_BLOCK_ID_QUERY,
  PAGE_IDS_IN_RANGE_QUERY,
  PAGE_BLOCK_IDS_IN_RANGE_QUERY,
  PAGES_WITH_ASSETS_QUERY,
  PAGES_WITH_CHANGED_BLOCKS_QUERY,
  CHANGED_ENTITIES_QUERY,
  CHANGED_BLOCKS_WITH_TEXT_QUERY,
  BLOCKS_WITH_WORDS_QUERIES,
  SEARCH_BLOCKS_QUERY,
  SEARCH_PAGES_QUERY,
  SEARCH_TAGS_QUERY,
  LIST_TAGS_QUERY,
  TASKS_WITH_STATUS_QUERY,
} from './sdk-graph-queries.ts';
import type { BoundedQuery } from './sdk-graph-queries.ts';
import type {
  QueryRequest,
  SdkDatabase,
  SdkGraphPortOptions,
  SdkGraphReadiness,
  SdkGraphSchema,
} from './sdk-graph-types.ts';

export type { SdkDatabase, SdkGraphPortOptions, SdkGraphReadiness, SdkGraphSchema } from './sdk-graph-types.ts';

export { SDK_DB_SCHEMA_QUERY, SDK_GRAPH_PAGE_SIZE, SDK_LEGACY_SCHEMA_QUERY } from './sdk-graph-queries.ts';

const DEFAULT_PROPERTIES_TTL_MS = 60_000;

/**
 * Native read adapter. All text goes through `datascriptQuery` inputs. The two exceptions are
 * entity IDs and UUID literals, which are validated before being inserted into a fixed query.
 * SDK maps are normalized before `toNode` sees them, which deliberately discards `content` and
 * `full-title` added by the host.
 */
export class SdkGraphPort implements GraphPort<GNode, PropertyInfo> {
  graph: string | null;
  readonly propsTtlMs: number;
  readonly #db: SdkDatabase;
  /** The same reads without sources, to look those up. */
  readonly #plain: SdkGraphPort | null;
  readonly #now: () => number;
  #props: Map<string, PropertyInfo> | null = null;
  #propsAt = 0;
  #schema: SdkGraphSchema | null = null;

  constructor(options: SdkGraphPortOptions) {
    this.#db = options.db;
    this.#plain = options.isPlain ? null : new SdkGraphPort({ ...options, isPlain: true });
    this.graph = options.graph;
    this.propsTtlMs = options.propsTtlMs ?? DEFAULT_PROPERTIES_TTL_MS;
    this.#now = options.now ?? Date.now;
  }

  async #query<T>(request: QueryRequest<T>): Promise<T> {
    try {
      const { source, maxResults } = queryParts(request.query);
      const result = await this.#db.datascriptQuery(source, ...request.inputs);
      if (request.enforceResultLimit) assertResultLimit(result, maxResults);

      return request.mapResult(result);
    } catch (error) {
      if (request.preserveGraphError && error instanceof GraphError) throw error;

      throw sdkQueryFailure(error);
    }
  }

  async #rows(query: string | BoundedQuery, ...inputs: unknown[]): Promise<Record<string, unknown>[]> {
    return this.#query({
      query,
      inputs,
      mapResult: sdkResultRows,
      enforceResultLimit: true,
      preserveGraphError: true,
    });
  }

  async #queryIds(query: string | BoundedQuery, ...inputs: unknown[]): Promise<number[]> {
    return this.#query({
      query,
      inputs,
      mapResult: (result) => uniqueIds(sdkResultIds(result)),
      enforceResultLimit: true,
      preserveGraphError: true,
    });
  }

  async #hasPositiveCount(query: string): Promise<boolean> {
    return this.#query({
      query,
      inputs: [],
      mapResult: (result) => sdkResultIds(result).some((count) => count > 0),
      enforceResultLimit: false,
      preserveGraphError: false,
    });
  }

  async #pullPattern(recursiveParent: boolean): Promise<{ pattern: string; props: Map<string, PropertyInfo> }> {
    const props = await this.properties();
    return { pattern: nodePullPattern(props, recursiveParent), props };
  }

  /**
   * The old Logseq OG Datascript schema returns `:block/content` instead of the DB-era
   * `:block/title` model. Do not silently reinterpret that field: `content` is deliberately
   * excluded from the new adapter's privacy boundary and needs a separately reviewed legacy
   * adapter before it can be used.
   */
  async schema(): Promise<SdkGraphSchema> {
    if (this.#schema) return this.#schema;
    if (await this.#hasPositiveCount(SDK_DB_SCHEMA_QUERY)) return (this.#schema = 'db');
    if (await this.#hasPositiveCount(SDK_LEGACY_SCHEMA_QUERY)) return (this.#schema = 'legacy');

    return (this.#schema = 'unknown');
  }

  async #requireDbSchema(): Promise<void> {
    const schema = await this.schema();
    if (schema !== 'db') throw unsupportedSchema(schema);
  }

  async #toNodes(
    rows: readonly Record<string, unknown>[],
    props: ReadonlyMap<string, PropertyInfo>,
    isWholePage = false,
  ): Promise<GNode[]> {
    const nodes = rows.map((row) => toNode(row, props)).filter((node): node is GNode => node !== null);
    return this.#plain ? withSources(nodes, plainReads(this.#plain), isWholePage) : nodes;
  }

  async properties(): Promise<Map<string, PropertyInfo>> {
    await this.#requireDbSchema();
    if (this.#props && this.#now() - this.#propsAt < this.propsTtlMs) return this.#props;

    const loaded = new Map<string, PropertyInfo>();

    for (const row of await this.#rows(PROPERTIES_QUERY)) {
      const info = propertyInfo(row);
      if (info) loaded.set(info.ident, info);
    }

    this.#props = loaded;
    this.#propsAt = this.#now();
    return loaded;
  }

  useGraph(graph: string): void {
    this.graph = graph;
    this.#plain?.useGraph(graph);
    this.dropPropertyCache();
    this.#schema = null;
  }

  dropPropertyCache(): void {
    this.#props = null;
    this.#plain?.dropPropertyCache();
  }

  async pageByTitle(title: string): Promise<GNode | null> {
    const { pattern, props } = await this.#pullPattern(true);
    const rows = await this.#rows(
      `[:find (pull ?p ${pattern}) :in $ ?name :where [?p :block/name ?name]]`,
      title.toLowerCase(),
    );
    return (await this.#toNodes(rows, props))[0] ?? null;
  }

  pageBlocks(pageId: number): Promise<GNode[]> {
    return this.#readPage(pageId, false);
  }

  pageBlocksWithChains(pageId: number): Promise<GNode[]> {
    return this.#readPage(pageId, true);
  }

  async #readPage(pageId: number, chains: boolean): Promise<GNode[]> {
    const { pattern, props } = await this.#pullPattern(chains);

    try {
      const rows = await this.#rows(
        boundedQuery(`[:find (pull ?b ${pattern}) :in $ ?pid :where [?b :block/page ?pid]]`, SDK_GRAPH_PAGE_SIZE),
        asId(pageId),
      );
      return await this.#toNodes(rows, props, true);
    } catch (error) {
      if (!(error instanceof GraphError) || error.code !== 'result-limit') throw error;

      return this.pageBlocksWithChainsComplete(pageId);
    }
  }

  async indexPageIds(): Promise<number[]> {
    await this.#requireDbSchema();
    return this.#queryIds(boundedQuery(PAGE_IDS_QUERY, SDK_GRAPH_PAGE_SIZE));
  }

  async #firstId(query: string, ...inputs: unknown[]): Promise<number | null> {
    return (await this.#queryIds(query, ...inputs))[0] ?? null;
  }

  /** Full DB-only page scan for native indexing; ordinary tool reads remain capped at 500. */
  async indexPageIdsComplete(): Promise<number[]> {
    await this.#requireDbSchema();
    const maxId = await this.#firstId(MAX_PAGE_ID_QUERY);
    if (maxId === null) return [];

    return completeIdsInRanges(maxId, (lower, upper) =>
      this.#queryIds(boundedQuery(PAGE_IDS_IN_RANGE_QUERY, SDK_GRAPH_PAGE_SIZE), lower, upper),
    );
  }

  /** Pages with a saved file of one of these types (an extension without its dot). */
  async pageIdsWithAssets(types: readonly string[]): Promise<number[]> {
    await this.#requireDbSchema();
    return this.#matchingIds(PAGES_WITH_ASSETS_QUERY, Number.MAX_SAFE_INTEGER, types);
  }

  /** Full block scan for indexing or a page that overflowed one SDK response. */
  async pageBlocksWithChainsComplete(pageId: number): Promise<GNode[]> {
    await this.#requireDbSchema();
    const normalizedPageId = asId(pageId);
    const maxId = await this.#firstId(MAX_PAGE_BLOCK_ID_QUERY, normalizedPageId);
    if (maxId === null) return [];

    const ids = await completeIdsInRanges(maxId, (lower, upper) =>
      this.#queryIds(boundedQuery(PAGE_BLOCK_IDS_IN_RANGE_QUERY, SDK_GRAPH_PAGE_SIZE), normalizedPageId, lower, upper),
    );
    return this.byIds(ids);
  }

  async indexChangedPageIds(since: number): Promise<number[]> {
    await this.#requireDbSchema();
    const checkpoint = asCheckpoint(since);
    const [blockIds, entityIds] = await Promise.all([
      this.#queryIds(boundedQuery(PAGES_WITH_CHANGED_BLOCKS_QUERY, SDK_GRAPH_PAGE_SIZE), checkpoint),
      this.#queryIds(boundedQuery(CHANGED_ENTITIES_QUERY, SDK_GRAPH_PAGE_SIZE), checkpoint),
    ]);
    return uniqueIds([...blockIds, ...entityIds]);
  }

  async byIds(ids: readonly number[]): Promise<GNode[]> {
    if (ids.length === 0) return [];

    const requested = ids.map(asId);
    const { pattern, props } = await this.#pullPattern(true);
    const rows: Record<string, unknown>[] = [];

    for (const batch of splitIntoChunks(uniqueIds(requested), SDK_GRAPH_PAGE_SIZE)) {
      rows.push(...(await this.#rows(`[:find (pull ?e ${pattern}) :in $ [?e ...]]`, batch)));
    }

    return inOrder(await this.#toNodes(rows, props), requested, ({ id }) => id);
  }

  async byUuids(uuids: readonly string[]): Promise<GNode[]> {
    if (uuids.length === 0) return [];

    const requested = uuids.map(requireUuid);
    const { pattern, props } = await this.#pullPattern(true);
    const rows: Record<string, unknown>[] = [];

    for (const batch of splitIntoChunks([...new Set(requested)], UUID_BATCH_SIZE)) {
      rows.push(...(await this.#rows(`[:find (pull ?e ${pattern}) :where ${uuidWhere(batch)}]`)));
    }

    return inOrder(await this.#toNodes(rows, props), requested, ({ uuid }) => uuid?.toLowerCase());
  }

  /** Retry overflowing fixed searches in disjoint entity ranges. Never accept a partial SDK response. */
  async #matchingIds(source: string, limit: number, ...inputs: unknown[]): Promise<number[]> {
    try {
      return await this.#queryIds(boundedQuery(source, limit), ...inputs);
    } catch (error) {
      if (!(error instanceof GraphError) || error.code !== 'result-limit' || limit !== Number.MAX_SAFE_INTEGER) {
        throw error;
      }

      const { highestId, inRange } = rangedSearch(source);
      const last = await this.#firstId(highestId, ...inputs);
      if (last === null) throw error;

      return completeIdsInRanges(last, (lower, upper) =>
        this.#queryIds(boundedQuery(inRange, SDK_GRAPH_PAGE_SIZE), ...inputs, lower, upper),
      );
    }
  }

  async childIds(parentIds: readonly number[], kind: ChildKind): Promise<number[]> {
    await this.#requireDbSchema();
    const ids: number[] = [];

    for (const batch of splitIntoChunks(parentIds.map(asId), SDK_GRAPH_PAGE_SIZE)) {
      ids.push(...(await this.#matchingIds(CHILD_QUERIES[kind], Number.MAX_SAFE_INTEGER, batch)));
    }

    return uniqueIds(ids);
  }

  async childBlocks(parentIds: readonly number[]): Promise<GNode[]> {
    return this.byIds(await this.childIds(parentIds, 'blocks'));
  }

  async backlinks(pageId: number, limit: number): Promise<GNode[]> {
    await this.#requireDbSchema();
    const ids = await this.#matchingIds('[:find ?b :in $ ?p :where [?b :block/refs ?p]]', limit, asId(pageId));
    return this.byIds(ids);
  }

  async withProperty(ident: string, limit: number): Promise<number[]> {
    if (!(await this.properties()).has(ident)) throw new GraphError('bad-property', 'unknown property');

    return this.#matchingIds(`[:find ?b :where [?b :${ident} _]]`, limit);
  }

  async journalByDay(day: number): Promise<GNode | null> {
    const { pattern, props } = await this.#pullPattern(true);
    const query = `[:find (pull ?e ${pattern}) :in $ ?d :where [?e :block/journal-day ?d]]`;
    return (await this.#toNodes(await this.#rows(query, asDay(day)), props))[0] ?? null;
  }

  async changedWith(text: string, since: number): Promise<string[]> {
    await this.#requireDbSchema();
    const rows = await this.#rows(
      boundedQuery(CHANGED_BLOCKS_WITH_TEXT_QUERY, SDK_GRAPH_PAGE_SIZE),
      text,
      asCheckpoint(since),
    );
    return rows
      .map((row) => row['block/uuid'])
      .filter((uuid): uuid is string => typeof uuid === 'string' && isUuid(uuid));
  }

  async blockIdsCreatedBetween(start: number, end: number): Promise<number[]> {
    await this.#requireDbSchema();
    const duration = asCheckpoint(end) - asCheckpoint(start);
    // Split busy days into smaller time windows if the SDK exceeds its response cap.
    return completeIdsInRanges(duration - 1, (lower, upper) =>
      this.#queryIds(CREATED_BLOCKS_QUERY, start + lower + 1, start + upper + 1),
    );
  }

  async searchBlocks(text: string): Promise<number[]> {
    await this.#requireDbSchema();
    return this.#matchingIds(SEARCH_BLOCKS_QUERY, Number.MAX_SAFE_INTEGER, text.toLowerCase());
  }

  /** The blocks holding each of these lowercase words. Throws when there are too many to list. */
  async blocksWithWords(words: readonly string[], place: WordPlace = 'text'): Promise<Map<string, number[]>> {
    await this.#requireDbSchema();
    return this.#query({
      query: BLOCKS_WITH_WORDS_QUERIES[place],
      inputs: [words],
      mapResult: sdkResultIdsByText,
      enforceResultLimit: true,
      preserveGraphError: true,
    });
  }

  async searchPages(text: string): Promise<number[]> {
    await this.#requireDbSchema();
    return this.#matchingIds(SEARCH_PAGES_QUERY, Number.MAX_SAFE_INTEGER, text.toLowerCase());
  }

  async searchTags(text: string): Promise<number[]> {
    await this.#requireDbSchema();
    return this.#matchingIds(SEARCH_TAGS_QUERY, Number.MAX_SAFE_INTEGER, text.toLowerCase());
  }

  async searchProperties(text: string): Promise<number[]> {
    await this.#requireDbSchema();
    return [...(await this.properties()).values()]
      .filter((property) => property.title.toLowerCase().includes(text.toLowerCase()))
      .map((property) => property.id);
  }

  async listTags(options: { limit: number }): Promise<number[]> {
    await this.#requireDbSchema();
    return this.#matchingIds(LIST_TAGS_QUERY, options.limit);
  }

  async #tagIds(names: readonly string[]): Promise<number[]> {
    const ids: number[] = [];

    for (const name of names) {
      const candidates = await this.byIds(await this.searchTags(name));
      const exact = candidates.find(
        (candidate) => candidate.title.toLowerCase() === name && candidate.ident?.includes('class/') === true,
      );
      if (!exact) return [];

      ids.push(exact.id);
    }

    return ids;
  }

  async listNodes(options: { limit: number; tags?: string; properties?: string }): Promise<number[]> {
    await this.#requireDbSchema();
    const tagNames = namesFromOption(options.tags);
    const propertyNames = namesFromOption(options.properties);
    const tagIds = await this.#tagIds(tagNames);
    if (tagNames.length > 0 && tagIds.length !== tagNames.length) return [];

    const props = await this.properties();
    const propertyIdents = identsOf(props, propertyNames);
    if (propertyIdents.some((ident) => ident === null)) return [];

    return this.#matchingIds(nodesWithQuery(tagIds, propertyIdents as string[]), options.limit);
  }

  async listTasks(options: { status?: string; limit: number }): Promise<number[]> {
    await this.#requireDbSchema();

    if (!options.status) {
      return this.#queryIds(boundedQuery('[:find ?b :where [?b :logseq.property/status _]]', options.limit));
    }

    return this.#queryIds(boundedQuery(TASKS_WITH_STATUS_QUERY, options.limit), options.status.toLowerCase());
  }

  async listPages(options: { journalOnly: boolean; limit: number }): Promise<number[]> {
    await this.#requireDbSchema();
    const where = options.journalOnly ? '[?p :block/name _] [?p :block/journal-day _]' : '[?p :block/name _]';
    return this.#matchingIds(`[:find ?p :where ${where}]`, options.limit);
  }

  /** Visible diagnostic fact for a command palette check; it does not return note text. */
  async readiness(): Promise<SdkGraphReadiness> {
    const schema = await this.schema();
    if (schema !== 'db') return { graph: this.graph, properties: 0, schema, supported: false };

    return { graph: this.graph, properties: (await this.properties()).size, schema, supported: true };
  }
}

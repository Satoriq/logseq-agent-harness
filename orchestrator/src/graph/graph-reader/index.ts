import { ednString, ednUuids } from '../edn-serialization.ts';
import { resultItems, resultRows, toNode } from '../graph-entities/index.ts';
import type { GNode, PropertyInfo } from '../graph-entities/index.ts';
import type { CliResult } from '../../tools/logseq-cli/index.ts';
import type { ChildKind, GraphPort, PageBatchPort, WordPlace } from '../../../../core/src/contracts/graph-port.ts';
import {
  CHILD_QUERIES,
  CREATED_BLOCKS_QUERY,
  GraphError,
  PROPERTIES_QUERY,
  isUuid,
  nodePullPattern,
  propertyInfo,
} from '../../../../core/src/graph/graph-query.ts';
import type { CliRunner, GraphPullPattern, GraphReaderOptions } from './types.ts';
import { isJournalDayInRange } from '../../../../core/src/shared/journal-day.ts';
import { withSources } from '../../../../core/src/graph/quoted-sources.ts';
import type { SourceReads } from '../../../../core/src/graph/quoted-sources.ts';
import { BLOCKS_WITH_WORDS_QUERIES } from '../../../../core/src/graph/sdk-graph-queries.ts';
import { sdkResultIdsByText } from '../../../../core/src/graph/sdk-result-normalizer.ts';

export type { CliRunner } from './types.ts';
export { GraphError, PROPERTIES_QUERY, isUuid, propertyInfo } from '../../../../core/src/graph/graph-query.ts';

/**
 * Read access to the graph through fixed Datascript queries run by the `logseq` CLI.
 *
 * Injection rules: user- or model-supplied values never go into the query text. They go
 * through --inputs as EDN literals built here (integers, validated UUIDs, JSON-escaped
 * strings). The only identifiers spliced into the pull pattern are property idents read
 * from the graph, and those must match a strict pattern.
 *
 * Properties read: all of yours (user.property/...), plugin properties, and Logseq's public
 * built-in ones (priority, deadline, scheduled, description, alias, ...). Task status has its own field.
 */

const DEFAULT_PROPERTIES_TTL_MS = 60_000;

/** What each command costs is starting it, so these take a list: one page or ten is one command. */
const BLOCKS_ON_PAGES = '[?page ...] :where [?e :block/page ?page]';
const LINKS_TO_PAGES = '[?page ...] :where [?e :block/refs ?page]';
const WITH_UUIDS = '[?uuid ...] :where [?e :block/uuid ?uuid]';
const CHILDREN_OF_BLOCKS = '[?parent ...] :where [?e :block/parent ?parent] [?e :block/page _]';
const NO_INPUTS = '[[]]';

function ednIds(ids: readonly number[]): string {
  for (const id of ids) if (!Number.isSafeInteger(id) || id < 0) throw new GraphError('bad-id', 'invalid entity id');
  return `[${ids.join(' ')}]`;
}

function isSameList(first: ReadonlyMap<string, PropertyInfo>, second: ReadonlyMap<string, PropertyInfo>): boolean {
  return JSON.stringify([...first.values()]) === JSON.stringify([...second.values()]);
}

export class GraphReader implements GraphPort<GNode, PropertyInfo>, PageBatchPort<GNode> {
  graph: string | null;
  graphRevision = 0;
  #run: CliRunner;
  #props: Map<string, PropertyInfo> | null = null;
  #propsAt = 0;
  readonly propsTtlMs: number;
  readonly #sourceReads: SourceReads;

  constructor(options: GraphReaderOptions) {
    this.#run = options.run;
    this.graph = options.graph;
    this.propsTtlMs = options.propsTtlMs ?? DEFAULT_PROPERTIES_TTL_MS;
    this.#sourceReads = {
      blocksOnPages: (pageIds) => this.#rawNodes(BLOCKS_ON_PAGES, `[${ednIds(pageIds)}]`, { withChains: false }),
      byUuids: (uuids) => this.#rawNodes(WITH_UUIDS, `[${ednUuids(uuids)}]`),
      writtenFrom: options.writtenFrom,
    };
  }

  async #query(query: string, inputs?: string): Promise<Record<string, unknown>[]> {
    const commandResult = await this.#run({
      command: ['query'],
      graph: this.graph,
      options: { query, ...(inputs !== undefined ? { inputs } : {}) },
    });
    if (!commandResult.ok) throw cliError(commandResult);

    return resultRows(commandResult.json);
  }

  /** Properties the orchestrator reads (ident → info). Cached; idents carry a random suffix, so rules match by title. */
  async properties(): Promise<Map<string, PropertyInfo>> {
    if (this.#props && Date.now() - this.#propsAt < this.propsTtlMs) return this.#props;

    return this.refreshProperties();
  }

  async refreshProperties(): Promise<Map<string, PropertyInfo>> {
    const revision = this.graphRevision;
    const rows = await this.#query(PROPERTIES_QUERY);
    if (revision !== this.graphRevision) throw new GraphError('graph-changed', 'Graph changed during property lookup.');

    const infos = rows.map(propertyInfo).filter((info): info is PropertyInfo => info !== null);
    const loaded = new Map(infos.map((info) => [info.ident, info]));
    this.#props = this.#props && isSameList(this.#props, loaded) ? this.#props : loaded;
    this.#propsAt = Date.now();
    return this.#props;
  }

  /** Each graph has its own property idents, and ai-access is read through them, so the list can't carry over. */
  /** Counts as a move even when the name stays: it can be a graph of the same name in another folder. */
  useGraph(graph: string): void {
    this.graphRevision += 1;
    this.graph = graph;
    this.dropPropertyCache();
  }

  /** Forget the cached property list (after the user adds a property, or in tests). */
  dropPropertyCache(): void {
    this.#props = null;
  }

  async #pullPattern(recursiveParent: boolean): Promise<GraphPullPattern> {
    const propertyInfoByIdent = await this.properties();
    return { pattern: nodePullPattern(propertyInfoByIdent, recursiveParent), props: propertyInfoByIdent };
  }

  /** The nodes `?e` that a fixed query finds from one list of ids, names or uuids. */
  async #nodesFor(source: string, inputs: string, options?: { withChains: boolean }): Promise<GNode[]> {
    return withSources(await this.#rawNodes(source, inputs, options), this.#sourceReads, source === BLOCKS_ON_PAGES);
  }

  async #rawNodes(source: string, inputs: string, { withChains = true } = {}): Promise<GNode[]> {
    if (inputs === NO_INPUTS) return [];

    const { pattern, props } = await this.#pullPattern(withChains);
    const rows = await this.#query(`[:find (pull ?e ${pattern}) :in $ ${source}]`, inputs);
    return rows.map((row) => toNode(row, props)).filter((node): node is GNode => node !== null);
  }

  /** A page by title (case-insensitive). */
  async pageByTitle(title: string): Promise<GNode | null> {
    return (await this.pagesByTitles([title]))[0] ?? null;
  }

  async pagesByTitles(titles: readonly string[]): Promise<GNode[]> {
    const names = titles.map((title) => ednString(title.toLowerCase())).join(' ');
    return this.#nodesFor('[?name ...] :where [?e :block/name ?name]', `[[${names}]]`);
  }

  /** All blocks on a page (flat; the caller builds the tree). */
  async pageBlocks(pageId: number): Promise<GNode[]> {
    return this.blocksOnPages([pageId]);
  }

  async blocksOnPages(pageIds: readonly number[]): Promise<GNode[]> {
    return this.#nodesFor(BLOCKS_ON_PAGES, `[${ednIds(pageIds)}]`, { withChains: false });
  }

  /**
   * All blocks on a page with their complete parent chains. Indexing needs this rather than the
   * lighter pageBlocks() form so a privacy mark on an ancestor can never be missed.
   */
  async pageBlocksWithChains(pageId: number): Promise<GNode[]> {
    return this.#nodesFor(BLOCKS_ON_PAGES, `[${ednIds([pageId])}]`);
  }

  /** Page ids that currently own at least one block. Kept as a fixed query for the indexer. */
  async indexPageIds(): Promise<number[]> {
    const commandResult = await this.#run({
      command: ['query'],
      graph: this.graph,
      options: { query: '[:find ?p :where [?b :block/page ?p]]' },
    });
    if (!commandResult.ok) throw cliError(commandResult);

    return [...new Set(idsFromTuples(commandResult.json))];
  }

  /**
   * Pages with a changed block or page entity since a previous completed index checkpoint.
   * This is deliberately two small fixed queries rather than one large graph pull: an orchestrator
   * restart should not make a healthy Logseq DB reread every note merely to verify old vectors.
   */
  async indexChangedPageIds(since: number): Promise<number[]> {
    if (!Number.isSafeInteger(since) || since < 0) throw new GraphError('bad-time', 'invalid index checkpoint');

    const inputs = `[${since}]`;
    // Keep these sequential. The app's DB worker is more important than saving one round trip
    // during a background sync, especially just after Logseq has started.
    const blockResult = await this.#run({
      command: ['query'],
      graph: this.graph,
      options: {
        query: '[:find ?p :in $ ?since :where [?b :block/page ?p] [?b :block/updated-at ?at] [(>= ?at ?since)]]',
        inputs,
      },
    });
    const pageResult = await this.#run({
      command: ['query'],
      graph: this.graph,
      options: { query: '[:find ?e :in $ ?since :where [?e :block/updated-at ?at] [(>= ?at ?since)]]', inputs },
    });
    if (!blockResult.ok) throw cliError(blockResult);
    if (!pageResult.ok) throw cliError(pageResult);

    return [...new Set([...idsFromTuples(blockResult.json), ...idsFromTuples(pageResult.json)])];
  }

  /** Entities by id with their full parent chain (for policy checks), in the order of `ids`. */
  async byIds(ids: readonly number[]): Promise<GNode[]> {
    const rankById = new Map(ids.map((id, index) => [id, index]));
    const nodes = await this.#nodesFor('[?e ...]', `[${ednIds(ids)}]`);
    return nodes.sort(
      (firstNode, secondNode) => (rankById.get(firstNode.id) ?? 0) - (rankById.get(secondNode.id) ?? 0),
    );
  }

  /** Entities by UUID with their full parent chain. */
  async byUuids(uuids: readonly string[]): Promise<GNode[]> {
    return this.#nodesFor(WITH_UUIDS, `[${ednUuids(uuids)}]`);
  }

  async childIds(parentIds: readonly number[], kind: ChildKind): Promise<number[]> {
    if (parentIds.length === 0) return [];

    const commandResult = await this.#run({
      command: ['query'],
      graph: this.graph,
      options: { query: CHILD_QUERIES[kind], inputs: `[${ednIds(parentIds)}]` },
    });
    if (!commandResult.ok) throw cliError(commandResult);

    return idsFromTuples(commandResult.json);
  }

  async childBlocks(parentIds: readonly number[]): Promise<GNode[]> {
    return this.#nodesFor(CHILDREN_OF_BLOCKS, `[${ednIds(parentIds)}]`);
  }

  /** Blocks that reference a page (backlinks), with parent chains. */
  async backlinks(pageId: number, limit: number): Promise<GNode[]> {
    return (await this.linksToPages([pageId])).slice(0, limit);
  }

  async linksToPages(pageIds: readonly number[]): Promise<GNode[]> {
    return this.#nodesFor(LINKS_TO_PAGES, `[${ednIds(pageIds)}]`);
  }

  /** Ids of everything (blocks and pages) that has a value for this property. */
  async withProperty(ident: string, limit: number): Promise<number[]> {
    const props = await this.properties();
    // Only idents read from the graph (already checked against PROPERTY_IDENT_RE) reach the query text.
    if (!props.has(ident)) throw new GraphError('bad-property', 'unknown property');

    const commandResult = await this.#run({
      command: ['query'],
      graph: this.graph,
      options: { query: `[:find ?b :where [?b :${ident} _]]` },
    });
    if (!commandResult.ok) throw cliError(commandResult);

    return idsFromTuples(commandResult.json).slice(0, limit);
  }

  /** The journal page for a day (YYYYMMDD), if it exists, with its chain. */
  async journalByDay(day: number): Promise<GNode | null> {
    if (!isJournalDayInRange(day)) {
      throw new GraphError('bad-day', 'invalid journal day');
    }

    return (await this.#nodesFor('?day :where [?e :block/journal-day ?day]', `[${day}]`))[0] ?? null;
  }

  /** Blocks with this text in them, changed since then. For a scan, so it asks for no more than ids. */
  async changedWith(text: string, since: number): Promise<string[]> {
    const commandResult = await this.#run({
      command: ['query'],
      graph: this.graph,
      options: {
        query:
          '[:find (pull ?b [:block/uuid]) :in $ ?text ?since :where [?b :block/title ?t] [(clojure.string/includes? ?t ?text)] [?b :block/updated-at ?at] [(>= ?at ?since)]]',
        inputs: `[${ednString(text)} ${since}]`,
      },
    });
    if (!commandResult.ok) throw new GraphError('cli', commandResult.stderr.trim().split('\n')[0] ?? 'query failed');

    return resultRows(commandResult.json)
      .map((row) => String(row['block/uuid']))
      .filter(isUuid);
  }

  async blockIdsCreatedBetween(start: number, end: number): Promise<number[]> {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) throw new GraphError('bad-time', 'Invalid dates');

    const result = await this.#run({
      command: ['query'],
      graph: this.graph,
      options: { query: CREATED_BLOCKS_QUERY, inputs: `[${start} ${end}]` },
    });
    if (!result.ok) throw cliError(result);

    return idsFromTuples(result.json);
  }

  async searchBlocks(text: string): Promise<number[]> {
    return this.#itemIds(['search', 'block'], { content: text });
  }

  async blocksWithWords(words: readonly string[], place: WordPlace = 'text'): Promise<Map<string, number[]>> {
    const commandResult = await this.#run({
      command: ['query'],
      graph: this.graph,
      options: {
        query: BLOCKS_WITH_WORDS_QUERIES[place].source,
        inputs: `[[${words.map(ednString).join(' ')}]]`,
      },
    });
    if (!commandResult.ok) throw cliError(commandResult);

    return sdkResultIdsByText(queryResult(commandResult.json));
  }

  async searchPages(text: string): Promise<number[]> {
    return this.#itemIds(['search', 'page'], { content: text });
  }

  /** Tag entities by title. The caller still resolves and privacy-checks the ids. */
  async searchTags(text: string): Promise<number[]> {
    return this.#itemIds(['search', 'tag'], { content: text });
  }

  /** Property entities by title. The caller still resolves and privacy-checks the ids. */
  async searchProperties(text: string): Promise<number[]> {
    return this.#itemIds(['search', 'property'], { content: text });
  }

  readonly supportsListOffsets = true;

  async listTags(options: { offset?: number; limit: number }): Promise<number[]> {
    return this.#itemIds(['list', 'tag'], {
      fields: 'id,title,ident,properties',
      limit: options.limit,
      ...(options.offset === undefined ? {} : { offset: options.offset }),
      sort: 'title',
      order: 'asc',
      'with-properties': true,
    });
  }

  /** Broad, still-filtered discovery for when pages/blocks alone are not enough. */
  async listNodes(options: { offset?: number; limit: number; tags?: string; properties?: string }): Promise<number[]> {
    return this.#itemIds(['list', 'node'], {
      fields: 'id,title,type,page-id,page-title,updated-at',
      limit: options.limit,
      ...(options.offset === undefined ? {} : { offset: options.offset }),
      sort: 'updated-at',
      order: 'desc',
      ...(options.tags ? { tags: options.tags } : {}),
      ...(options.properties ? { properties: options.properties } : {}),
    });
  }

  async listTasks(options: { status?: string; limit: number }): Promise<number[]> {
    return this.#itemIds(['list', 'task'], {
      fields: 'id,title,status',
      limit: options.limit,
      ...(options.status ? { status: options.status } : {}),
    });
  }

  async listPages(options: { journalOnly: boolean; offset?: number; limit: number }): Promise<number[]> {
    return this.#itemIds(['list', 'page'], {
      fields: 'id,title',
      limit: options.limit,
      ...(options.offset === undefined ? {} : { offset: options.offset }),
      sort: 'updated-at',
      order: 'desc',
      ...(options.journalOnly ? { 'journal-only': true } : {}),
    });
  }

  async #itemIds(command: string[], options: Record<string, string | number | boolean>): Promise<number[]> {
    const commandResult = await this.#run({ command, graph: this.graph, options });
    if (!commandResult.ok) throw cliError(commandResult);

    const ids: number[] = [];

    for (const item of resultItems(commandResult.json)) {
      const id = item['db/id'] ?? item.id;
      if (typeof id === 'number' && Number.isSafeInteger(id)) ids.push(id);
    }

    return ids;
  }
}

function queryResult(responseJson: unknown): unknown {
  return (responseJson as { data?: { result?: unknown } } | null)?.data?.result;
}

function idsFromTuples(responseJson: unknown): number[] {
  const result = queryResult(responseJson);
  if (!Array.isArray(result)) return [];

  const ids: number[] = [];

  for (const row of result) {
    const value: unknown = Array.isArray(row) ? row[0] : row;
    if (typeof value === 'number' && Number.isSafeInteger(value)) ids.push(value);
  }

  return ids;
}

function cliError(commandResult: CliResult): GraphError {
  const errorData = (commandResult.json as { error?: { code?: unknown; message?: unknown } } | null)?.error;
  const code = typeof errorData?.code === 'string' ? errorData.code : `exit-${commandResult.exitCode}`;
  const message =
    typeof errorData?.message === 'string'
      ? errorData.message
      : (commandResult.stderr.trim().split('\n')[0] ?? 'logseq CLI failed');
  return new GraphError(code, message);
}

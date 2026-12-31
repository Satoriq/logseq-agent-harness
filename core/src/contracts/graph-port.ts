export type ChildKind = 'pages' | 'blocks';
/** In a block's own text, or in the names of the pages that its text links to. */
export type WordPlace = 'text' | 'linkedNames';

/**
 * Runtime-neutral graph-read surface.
 *
 * The Companion implements this with the Logseq CLI today. The plugin will
 * implement it with the SDK. Core callers never receive CLI JSON or raw SDK
 * values: each adapter normalizes them into the same node and property shapes.
 */
export interface GraphPort<TNode, TPropertyInfo> {
  graph: string | null;
  readonly graphRevision?: number;
  properties(): Promise<ReadonlyMap<string, TPropertyInfo>>;
  /**
   * Loads the property list again and returns it: the same map as before when nothing in it changed. An adapter
   * whose reads are fast leaves this out, and the list is then dropped and loaded before the read.
   */
  refreshProperties?(): Promise<ReadonlyMap<string, TPropertyInfo>>;
  useGraph(graph: string): void;
  dropPropertyCache(): void;

  pageByTitle(title: string): Promise<TNode | null>;
  pageBlocks(pageId: number): Promise<TNode[]>;
  pageBlocksWithChains(pageId: number): Promise<TNode[]>;
  indexPageIds(): Promise<number[]>;
  indexChangedPageIds(since: number): Promise<number[]>;
  byIds(ids: readonly number[]): Promise<TNode[]>;
  byUuids(uuids: readonly string[]): Promise<TNode[]>;
  /** The ids right under these pages or blocks: the pages inside them, or the blocks. */
  childIds(parentIds: readonly number[], kind: ChildKind): Promise<number[]>;
  /** The blocks right under these pages or blocks, with their parent chains. */
  childBlocks(parentIds: readonly number[]): Promise<TNode[]>;
  backlinks(pageId: number, limit: number): Promise<TNode[]>;
  withProperty(ident: string, limit: number): Promise<number[]>;
  journalByDay(day: number): Promise<TNode | null>;
  changedWith(text: string, since: number): Promise<string[]>;
  blockIdsCreatedBetween(start: number, end: number): Promise<number[]>;
  searchBlocks(text: string): Promise<number[]>;
  /** The blocks and pages with each of these lowercase words, in one read of the graph. By default in their text. */
  blocksWithWords(words: readonly string[], place?: WordPlace): Promise<Map<string, number[]>>;
  searchPages(text: string): Promise<number[]>;
  searchTags(text: string): Promise<number[]>;
  searchProperties(text: string): Promise<number[]>;
  readonly supportsListOffsets?: boolean;
  listTags(options: { limit: number; offset?: number }): Promise<number[]>;
  listNodes(options: { limit: number; offset?: number; tags?: string; properties?: string }): Promise<number[]>;
  listTasks(options: { status?: string; limit: number }): Promise<number[]>;
  listPages(options: { journalOnly: boolean; limit: number; offset?: number }): Promise<number[]>;
}

/** Reads about several pages with one query. Only the Orchestrator needs them: each of its queries starts a program. */
export interface PageBatchPort<TNode> {
  pagesByTitles(titles: readonly string[]): Promise<TNode[]>;
  /** Flat, and without parent chains, like `pageBlocks`. */
  blocksOnPages(pageIds: readonly number[]): Promise<TNode[]>;
  linksToPages(pageIds: readonly number[]): Promise<TNode[]>;
}

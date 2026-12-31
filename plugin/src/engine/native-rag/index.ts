import { NORMAL_SEARCH } from '../../../../core/src/contracts/search-settings.ts';
import { lexical } from '../lexical/service.ts';
import { searchProject, splitQuestion } from '../../../../core/src/tools/search-scope.ts';
import { chatBlocks, searchWithin } from './project-filter.ts';
import { selectRankedChunks } from './hybrid-results.ts';
import { vectorViews } from './vector-views.ts';
import { isUuid } from '../../../../core/src/shared/guards.ts';
import { isPage } from '../../../../core/src/graph/graph-entities.ts';
import type { GNode, PropertyInfo } from '../../../../core/src/graph/graph-entities.ts';
import type { GraphPort } from '../../../../core/src/contracts/graph-port.ts';
import type { Locality, Policy } from '../../../../core/src/policy/privacy-policy.ts';
import { compileBannedTerms } from '../../../../core/src/policy/banned-words.ts';
import { wholePages } from '../../../../core/src/graph/whole-pages.ts';
import { ProjectScopes } from '../../../../core/src/projects/project-scopes.ts';
import type { RagChunk } from '../../../../core/src/rag/rag-chunker.ts';
import { createWebExclusiveLock } from '../storage/index.ts';
import type { FileStorageLike, WebLocksNavigatorLike } from '../storage/index.ts';
import type { SdkGraphPort } from '../sdk-graph/index.ts';
import { QWEN_NOTES_PROFILE } from './embedding-profiles.ts';
import type { EmbeddingProfile, MinScores } from './embedding-profiles.ts';
import { toContext, toRefs } from './search-results.ts';
import { chunkersFor } from './privacy-chunkers.ts';
import type { PrivacyChunkers } from './privacy-chunkers.ts';
import type { RagSearchPurpose } from './native-rag-constants.ts';
import { IndexingPass, type IndexingPassOptions } from './indexing-pass.ts';
import { StoredIndex } from './stored-index.ts';
import { inProcessRagVectorStore } from './vector-store.ts';
import type { LimitedPage, RagVectorStorePort, SearchWithin } from './vector-store.ts';
import type { Manifest } from './rag-manifest.ts';
import { mayFindChats, resultLimit } from './search-options.ts';
import type { ChatFilter, NativeRagSearchOptions } from './search-options.ts';
import { questionHits } from './question-hits.ts';
import type { HitSources } from './question-hits.ts';

export type { NativeRagSearchOptions } from './search-options.ts';
export { NATIVE_RAG_LEGACY_INDEX_KEY, NATIVE_RAG_MANIFEST_KEY } from './rag-manifest.ts';

export const NATIVE_RAG_LOCK = 'rag-index';

// Qwen's WebGPU session is intentionally fed a small batch. A direct embedder
// receives two texts at a time; the production worker accepts a larger logical
// job and keeps its own physical GPU batches at two.
const EMBEDDING_BATCH_SIZE = 2;

const MAX_EMBEDDING_JOB_SIZE = 32;

const GRAPH_CHECK_EVERY_PAGES = 50;

import type { NativeRagResult, NativeRagContext, NativeRagBuildProgress } from './result-types.ts';
export type { NativeRagResult, NativeRagContext, NativeRagBuildProgress } from './result-types.ts';

/** Which part of the graph an index covers. Without it, every visible note is indexed. */
export type IndexedContent = {
  pageIds(): Promise<number[]>;
  /** Whether a changed block can matter to this index; every one does by default. */
  covers?(node: GNode): boolean;
  /** Saved with each page: another number means that it has to be read again. The privacy rules' own by default. */
  stamp?(policyUpdatedAt: number): number;
  /** Whether a page saved with this stamp has its text cut as a new build would. Without it, always. */
  isCutTheSameWay?: (stamp: number) => boolean;
  /** The page with the saved chats, if this index has them next to other pages. */
  chatPageId?(): Promise<number | null>;
  /** Whether a search may show this block; every indexed one by default. */
  finds?(node: GNode, chats: ChatFilter): boolean;
  /** Picks from chunks that already passed the privacy filter. */
  select(blocks: readonly GNode[], chunks: readonly RagChunk[]): RagChunk[];
};

export type NativeRagOptions = {
  /** The embedding model's prompts, minimum scores and storage folder; Qwen3 for notes by default. */
  profile?: EmbeddingProfile;
  content?: IndexedContent;
  /** Pages that are never indexed; those that a note search leaves out by default. */
  withheldPages?: readonly string[];
  defaultRrf?: () => boolean;
  bm25Cutoff?: () => number;
  /** Prefers notes from different pages; off by default. */
  sourceDiversity?: () => boolean;
  /** Read for each search, so a changed limit needs no new index; the profile's own scores by default. */
  minScores?: () => MinScores;
  graphName: string;
  graph: SdkGraphPort;
  policy: Policy;
  storage: FileStorageLike;
  /** Embeds questions, and the indexed texts too unless `embedDocuments` does that. */
  embed: IndexingPassOptions['embed'];
  embedDocuments?: IndexingPassOptions['embed'];
  /**
   * A logical request size for an embedder that re-batches internally. Direct
   * embedders retain the safe two-text default above.
   */
  embedJobSize?: number;
  ensureGraph: () => Promise<void>;
  /** The saved privacy snapshot's version: a change re-chunks pages (reusing unchanged vectors). */
  policyUpdatedAt: number;
  bannedWords: () => Promise<readonly string[]>;
  /** UI-only progress; no graph text leaves this indexer through this callback. */
  onProgress?: (progress: NativeRagBuildProgress) => void;
  locks?: WebLocksNavigatorLike;
  now?: () => number;
  /**
   * Where vectors are parsed, kept and scored. The plugin passes its vector
   * worker, so a question never blocks Logseq; the default runs in-process.
   */
  vectors?: RagVectorStorePort;
};

function isResultLimit(error: unknown): boolean {
  return error instanceof Error && (error as Error & { code?: unknown }).code === 'result-limit';
}

/**
 * Durable, graph-scoped embedding index. It only embeds text allowed to a local model.
 *
 * - Vectors only: shards hold block UUID, page id, fragment ordinal, a chunk
 *   hash and a float16 vector. No note text is stored; v1's plaintext index is
 *   deleted on the first build, like a v2 index.
 * - Resumable: a build checkpoints its shards and manifest as it goes, so an
 *   interrupted build continues with the pages it had not finished.
 * - Incremental: a page is re-chunked from the live graph and only fragments
 *   whose hash changed are embedded again; DB edits refresh just their pages.
 * - Privacy at retrieval: every hit is re-read from the live graph and
 *   re-rendered for the requesting model's locality, and banned words are
 *   checked again, so a stale vector can never surface hidden or deleted text.
 * - Hybrid: combine independent BM25F and vector results or fuse their ranks after live checks.
 */
export class NativeRag {
  readonly #options: NativeRagOptions;
  readonly #profile: EmbeddingProfile;
  readonly #embedJobSize: number;
  readonly #chunkers: PrivacyChunkers;
  /** What a search gets that did not ask for past chats, whatever is indexed. */
  readonly #chunkersWithoutChats: PrivacyChunkers;
  readonly #vectors: RagVectorStorePort;
  readonly #projects: ProjectScopes;

  readonly #index: StoredIndex;
  #queue: Promise<void> = Promise.resolve();
  #building: Promise<void> | null = null;
  #disposed = false;

  constructor(options: NativeRagOptions) {
    if (!options || typeof options.embed !== 'function' || typeof options.ensureGraph !== 'function') {
      throw new Error('Native RAG requires graph, policy, embedding, and graph guard ports.');
    }

    this.#options = options;
    this.#profile = options.profile ?? QWEN_NOTES_PROFILE;
    const requestedJobSize = options.embedJobSize ?? EMBEDDING_BATCH_SIZE;

    if (!Number.isSafeInteger(requestedJobSize) || requestedJobSize < 1 || requestedJobSize > MAX_EMBEDDING_JOB_SIZE) {
      throw new Error(`Native RAG embedding job size must be between 1 and ${MAX_EMBEDDING_JOB_SIZE}.`);
    }

    this.#embedJobSize = requestedJobSize;
    this.#vectors = options.vectors ?? inProcessRagVectorStore();
    this.#index = new StoredIndex({
      profile: this.#profile,
      graphName: options.graphName,
      storage: options.storage,
      vectors: this.#vectors,
      now: () => this.#now(),
    });
    const dependencies = {
      reader: options.graph as unknown as GraphPort<GNode, PropertyInfo>,
      policy: options.policy,
      ensureGraph: options.ensureGraph,
      propertyMode: 'names' as const,
    };
    this.#projects = new ProjectScopes({ ...dependencies, pages: wholePages(options.graph) });
    this.#chunkers = chunkersFor(dependencies, options.withheldPages);
    this.#chunkersWithoutChats = chunkersFor(dependencies);
  }

  /** Resumes an interrupted build, or refreshes what changed since the last complete one. */
  async rebuild(options: { fromScratch?: boolean } = {}): Promise<void> {
    if (options.fromScratch) await this.reset();

    if (!this.#building) {
      this.#building = this.#runSerialized(() => this.#buildIndex()).finally(() => {
        this.#building = null;
      });
    }

    return this.#building;
  }

  /** Re-indexes just the pages of these changed blocks (from DB change events). */
  async refresh(blockUuids: readonly string[]): Promise<void> {
    return this.#runSerialized(() => this.#reindexChangedPages(blockUuids));
  }

  /** Removes every stored index value for this graph, of any store version. */
  async reset(): Promise<void> {
    return this.#runSerialized(() => this.#index.reset());
  }

  /** Frees this index's vectors once any running build or refresh has finished. */
  async dispose(): Promise<void> {
    this.#disposed = true;
    return this.#runSerialized(() => this.#vectors.dispose());
  }

  /** Lets DB-change listeners refresh only an index the user explicitly built. */
  async hasIndex(): Promise<boolean> {
    await this.#index.ensureManifest();
    return this.#index.manifest !== null;
  }

  /** True when the saved vectors were made in an older way; searching them works, a new build is better. */
  async isOutdated(): Promise<boolean> {
    if (!(await this.hasIndex())) return false;

    return this.#index.isOutdated || this.#index.hasOlderPieces(this.#options.content?.isCutTheSameWay);
  }

  /** Loads the index's vectors before the first question needs them. False without an index. */
  async open(): Promise<boolean> {
    return !this.#disposed && this.#openForSearch();
  }

  async search(question: string, options: NativeRagSearchOptions = {}): Promise<NativeRagResult[]> {
    if (this.#disposed) return [];

    const epoch = lexical.epoch;
    const revision = this.#options.policy.revision;
    const results = await this.#search(question, options);
    if (!results.length) return [];

    await this.#options.ensureGraph();
    return this.#disposed || revision !== this.#options.policy.revision || epoch !== lexical.epoch ? [] : results;
  }

  #threshold(purpose: RagSearchPurpose, override?: number) {
    if (this.#profile.matchesExactWords && override !== undefined) return override;

    return (this.#options.minScores?.() ?? this.#profile.minScore)[purpose];
  }
  #useFusion(options: NativeRagSearchOptions) {
    return options.rrf ?? this.#options.defaultRrf?.() ?? NORMAL_SEARCH.rrf;
  }

  async #lexicalPolicy(options: NativeRagSearchOptions, restricted: boolean) {
    if (restricted || !this.#profile.matchesExactWords || options.allowLexical === false) return undefined;

    return this.#options.policy.lexicalKey(await this.#options.bannedWords());
  }

  async #search(question: string, options: NativeRagSearchOptions): Promise<NativeRagResult[]> {
    const { locality = 'local', purpose = 'automatic' } = options;
    const limit = resultLimit(options, this.#profile.matchesExactWords);
    const { query, scope } = splitQuestion(question);
    if (query.trim() === '' || !(await this.#openForSearch())) return [];

    const project = searchProject(scope, options.project);
    const within = await this.#within({ ...options, locality, project });
    if (within === null) return [];

    const { itemPage, limitedPage, chunkers } = await this.#chatAccess(options, project);
    const minScore = this.#threshold(purpose, options.gemmaCutoff);
    const lexicalPolicy = await this.#lexicalPolicy(options, Boolean(scope ?? within));
    const rankings = await questionHits(query, this.#sources(chunkers), {
      ...{ minScore, locality, within, limitedPage, lexicalPolicy },
    });

    const { graph, bannedWords } = this.#options;
    const sources = { graph, bannedWords, chunker: chunkers[locality], content: this.#options.content };
    const variety = { diverse: this.#diverse(), perItem: within !== undefined, itemPage };
    const rrf = this.#useFusion(options);
    return selectRankedChunks(rankings, sources, {
      ...options,
      ...{ rrf, limit, scope, variety },
      bm25Cutoff: options.bm25Cutoff ?? this.#options.bm25Cutoff?.(),
      finds: this.#finds(options),
    });
  }

  /** A search that may not have the saved chats neither scores their page nor renders a block of it. */
  async #chatAccess(options: NativeRagSearchOptions, project: string | undefined) {
    const itemPage = (await this.#options.content?.chatPageId?.()) ?? undefined;
    const roots = mayFindChats(options, project) ? options.projectChats : [];
    const limitedPage: LimitedPage | undefined =
      itemPage !== undefined && roots !== undefined
        ? { pageId: itemPage, uuids: await chatBlocks(this.#options.graph, roots) }
        : undefined;
    const chunkers = mayFindChats(options, project) ? this.#chunkers : this.#chunkersWithoutChats;
    return { itemPage, limitedPage, chunkers };
  }

  #finds(chats: ChatFilter): (node: GNode) => boolean {
    return (node) => this.#options.content?.finds?.(node, chats) ?? true;
  }

  #sources(chunkers: HitSources['chunkers']): HitSources {
    const { graph, embed } = this.#options;
    return {
      ...{ graph, embed, vectors: this.#vectors, profile: this.#profile, chunkers },
      savedEmbedding: this.#index.manifest?.embedding ?? this.#profile.embedding,
    };
  }

  #diverse(): boolean {
    return this.#options.sourceDiversity?.() ?? false;
  }

  async #within(options: NativeRagSearchOptions & { locality: Locality }): Promise<SearchWithin | null | undefined> {
    const { project: uuid, locality, projectChats = [] } = options;
    if (uuid === undefined) return undefined;

    const chats = mayFindChats(options, uuid) ? projectChats : [];
    return searchWithin(this.#options.graph, this.#projects, { uuid, locality, chats });
  }

  /**
   * True when a built index with pages is loaded. A chat must never turn its
   * first short question into a whole-graph indexing job: explicit RAG setup
   * builds, and ordinary chat only uses an index that already exists.
   */
  async #openForSearch(): Promise<boolean> {
    await this.#options.ensureGraph();
    if (!(await this.hasIndex())) return false;

    await this.#index.ensureShards();
    return !this.#index.isEmpty;
  }

  /**
   * Block references only, for an Orchestrator chat: the orchestrator re-reads and
   * re-renders them through its own privacy view. Hits not visible to the
   * requesting model's locality are already left out here.
   */
  async searchRefs(
    query: string,
    options: { locality: Locality; purpose: RagSearchPurpose; project?: string | undefined },
  ): Promise<{ uuid: string; ordinal: number }[]> {
    return toRefs(await this.search(query, options));
  }

  async context(query: string, options: NativeRagSearchOptions = {}): Promise<NativeRagContext> {
    return toContext(await this.search(query, options));
  }

  #runSerialized<T>(task: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(() => createWebExclusiveLock(this.#options.locks).runExclusive(NATIVE_RAG_LOCK, task));
    this.#queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  get #stamp(): number {
    const { content, policyUpdatedAt } = this.#options;
    return content?.stamp?.(policyUpdatedAt) ?? policyUpdatedAt;
  }

  async #buildIndex(): Promise<void> {
    await this.#options.ensureGraph();
    const manifest = await this.#index.openForBuild();
    manifest.passStartedAt ??= this.#now();
    const { content, graph } = this.#options;
    const pageIds = await (content?.pageIds() ?? graph.indexPageIdsComplete());
    await this.#index.keepOnly(new Set(pageIds));
    const outdated = await this.#pagesToIndex(manifest, pageIds);
    manifest.complete = false;
    await this.#indexPages(outdated);
    manifest.complete = true;
    manifest.privacyViews = true;
    manifest.embedding = this.#profile.embedding;
    manifest.checkpoint = manifest.passStartedAt ?? this.#now();
    manifest.passStartedAt = null;
    this.#options.onProgress?.({ phase: 'saving', pages: outdated.length, totalPages: outdated.length });
    await this.#index.write();
  }

  /** Pages an interrupted pass or a privacy change left over; otherwise those edited since the last pass. */
  async #pagesToIndex(manifest: Manifest, pageIds: number[]): Promise<number[]> {
    if (this.#index.isOutdated) return pageIds;

    const stamp = this.#stamp;
    const unfinished = pageIds.filter((pageId) => manifest.pages[String(pageId)]?.policy !== stamp);
    if (!manifest.complete || unfinished.length > 0) return unfinished;

    const current = new Set(pageIds);

    try {
      const changed = await this.#options.graph.indexChangedPageIds(manifest.checkpoint);
      return [...new Set(changed)].filter((pageId) => current.has(pageId));
    } catch (error) {
      if (!isResultLimit(error)) throw error;

      // Too many changes to list: re-chunk every page; unchanged fragments keep their vectors.
      return [...current];
    }
  }

  async #reindexChangedPages(blockUuids: readonly string[]): Promise<void> {
    await this.#index.ensureShards();
    if (!this.#index.manifest) return;

    await this.#options.ensureGraph();
    const changed = new Set(
      blockUuids.filter((uuid) => typeof uuid === 'string' && isUuid(uuid)).map((uuid) => uuid.toLowerCase()),
    );
    if (changed.size === 0) return;

    const pageIds = new Set(this.#index.pagesWithAnyBlock(changed));

    const { content, graph } = this.#options;

    for (const node of await graph.byUuids([...changed])) {
      if (content?.covers?.(node) === false) continue;

      if (isPage(node)) pageIds.add(node.id);
      else if (node.pageId !== null) pageIds.add(node.pageId);
    }

    if (pageIds.size === 0) return;

    await this.#indexPages([...pageIds]);
    await this.#index.write();
  }

  /** Re-chunks each page from the live graph (both visibility views, banned words left out) and indexes its fragments. */
  async #indexPages(pageIds: readonly number[]): Promise<void> {
    const bannedTerms = compileBannedTerms(await this.#options.bannedWords());
    const embedDocuments = this.#options.embedDocuments ?? this.#options.embed;
    let scanned = 0;

    const report = (inFlight = 0): void => {
      const progress = pass.progress;
      this.#options.onProgress?.({
        phase: 'indexing',
        totalPages: pageIds.length,
        scanned,
        ...progress,
        embedded: progress.embedded + inFlight,
      });
    };

    const pass = new IndexingPass({
      report,
      index: this.#index,
      embed: (texts, onEmbedded) => embedDocuments(texts.map(this.#profile.document), onEmbedded),
      embedJobSize: this.#embedJobSize,
      policy: this.#stamp,
      now: () => this.#now(),
    });
    report();

    for (const [position, pageId] of pageIds.entries()) {
      if (position > 0 && position % GRAPH_CHECK_EVERY_PAGES === 0) await this.#options.ensureGraph();

      const blocks = await this.#options.graph.pageBlocksWithChainsComplete(pageId);
      const chunks = await vectorViews(blocks, this.#chunkers, { banned: bannedTerms, content: this.#options.content });
      scanned = position + 1;
      await pass.add(pageId, chunks);
      report();
      await pass.checkpointIfDue();
    }

    await pass.finish();
    report();
  }

  #now(): number {
    return (this.#options.now ?? Date.now)();
  }
}

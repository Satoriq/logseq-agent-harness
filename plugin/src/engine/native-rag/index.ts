import { searchProject, splitQuestion, type SearchScope } from '../../../../core/src/tools/search-scope.ts';
import { searchWithin } from './project-filter.ts';
import { searchReadings, selectSources } from './source-selection.ts';
import { withDirectChildren } from './found-blocks.ts';
import { EXCLUDED_NOTE_PAGES } from '../../../../core/src/contracts/chat-memory.ts';
import { isUuid } from '../../../../core/src/shared/guards.ts';
import { isPage } from '../../../../core/src/graph/graph-entities.ts';
import type { GNode, PropertyInfo } from '../../../../core/src/graph/graph-entities.ts';
import type { GraphPort } from '../../../../core/src/contracts/graph-port.ts';
import type { Policy } from '../../../../core/src/policy/privacy-policy.ts';
import type { Locality } from '../../../../core/src/policy/privacy-policy.ts';
import { compileBannedTerms, matchedTerms, type BannedTerm } from '../../../../core/src/policy/banned-words.ts';
import { wholePages } from '../../../../core/src/graph/whole-pages.ts';
import { ProjectScopes } from '../../../../core/src/projects/project-scopes.ts';
import { RagChunker } from '../../../../core/src/rag/rag-chunker.ts';
import type { RagChunk } from '../../../../core/src/rag/rag-chunker.ts';
import { createWebExclusiveLock } from '../storage/index.ts';
import type { FileStorageLike, WebLocksNavigatorLike } from '../storage/index.ts';
import type { SdkGraphPort } from '../sdk-graph/index.ts';
import { QWEN_NOTES_PROFILE } from './embedding-profiles.ts';
import type { EmbeddingProfile } from './embedding-profiles.ts';
import { toContext, toRefs } from './search-results.ts';
import { sha256Hex } from './text-hash.ts';
import { BROWSER_MODEL_RESULTS, MAX_RESULTS } from './native-rag-constants.ts';
import type { NativeRagContextOptions, NativeRagSearchOptions } from './search-options.ts';
import { withPieces } from './note-pieces.ts';
import { IndexingPass, type IndexingPassOptions } from './indexing-pass.ts';
import { StoredIndex } from './stored-index.ts';
import { inProcessRagVectorStore } from './vector-store.ts';
import type { RagVectorStorePort, SearchWithin } from './vector-store.ts';
import type { Manifest } from './rag-manifest.ts';
import { questionHits } from './question-hits.ts';
import type { HitSources } from './question-hits.ts';
import type { RankedHit } from './hit-ranking.ts';

export { NATIVE_RAG_LEGACY_INDEX_KEY, NATIVE_RAG_MANIFEST_KEY } from './rag-manifest.ts';

export const NATIVE_RAG_LOCK = 'rag-index';

// Qwen's WebGPU session is intentionally fed a small batch. A direct embedder
// receives two texts at a time; the production worker accepts a larger logical
// job and keeps its own physical GPU batches at two.
const EMBEDDING_BATCH_SIZE = 2;

const MAX_EMBEDDING_JOB_SIZE = 32;

const GRAPH_CHECK_EVERY_PAGES = 50;

const LIVE_POOL = 12;

export type NativeRagResult = { uuid: string; ordinal: number; label: string; text: string; score: number };

export type NativeRagContext = {
  text: string;
  sources: readonly { uuid: string; label: string }[];
  /** Most relevant first, so a prompt-size fit can drop the least relevant passage first. */
  passages: readonly { uuid: string; label: string; text: string }[];
};

export type NativeRagBuildProgress =
  | {
      phase: 'indexing';
      scanned: number;
      pages: number;
      totalPages: number;
      embedded: number;
      reused: number;
      chunks: number;
    }
  | { phase: 'saving'; pages: number; totalPages: number };

/** Which part of the graph an index covers. Without it, every visible note is indexed. */
export type IndexedContent = {
  pageIds(): Promise<number[]>;
  /** Picks from chunks that already passed the privacy filter. */
  select(blocks: readonly GNode[], chunks: readonly RagChunk[]): RagChunk[];
};

export type NativeRagOptions = {
  /** The embedding model's prompts, minimum scores and storage folder; Qwen3 for notes by default. */
  profile?: EmbeddingProfile;
  content?: IndexedContent;
  sourceDiversity?: () => boolean;
  /** A quick look at every vector picks the ones to score exactly (packed-vectors.ts); off by default. */
  quickSearch?: () => boolean;
  /** Characters in one extra piece of a long note (note-pieces.ts); 0, the default, adds none. */
  pieceSize?: () => number;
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

// Metadata can be clipped before the end of the separately displayed citation label.
function permittedChunk(chunk: RagChunk, terms: readonly BannedTerm[]): boolean {
  return matchedTerms(chunk.text, terms).length === 0 && matchedTerms(chunk.source.label, terms).length === 0;
}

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
 * - Hybrid: exact text matches from the DB lift vector hits a little.
 */
export class NativeRag {
  readonly #options: NativeRagOptions;
  readonly #profile: EmbeddingProfile;
  readonly #embedJobSize: number;
  readonly #chunkers: Readonly<Record<Locality, RagChunker>>;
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
      pieceSize: () => this.#pieceSize(),
    });
    const dependencies = {
      reader: options.graph as unknown as GraphPort<GNode, PropertyInfo>,
      policy: options.policy,
      ensureGraph: options.ensureGraph,
      propertyMode: 'names' as const,
    };
    this.#projects = new ProjectScopes({ ...dependencies, pages: wholePages(options.graph) });
    const chunkerFor = (locality: Locality): RagChunker =>
      new RagChunker(dependencies, { withheldPages: EXCLUDED_NOTE_PAGES, hash: sha256Hex, locality });
    this.#chunkers = { local: chunkerFor('local'), cloud: chunkerFor('cloud') };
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
    return (await this.hasIndex()) && this.#index.isOutdated;
  }

  /** Loads the index's vectors before the first question needs them. False without an index. */
  async open(): Promise<boolean> {
    return !this.#disposed && this.#openForSearch();
  }

  async search(question: string, options: NativeRagSearchOptions = {}): Promise<NativeRagResult[]> {
    if (this.#disposed) return [];

    const revision = this.#options.policy.revision;
    const results = await this.#search(question, options);
    if (!results.length) return [];

    await this.#options.ensureGraph();
    return this.#disposed || revision !== this.#options.policy.revision ? [] : results;
  }

  async #search(question: string, options: NativeRagSearchOptions): Promise<NativeRagResult[]> {
    const { limit = MAX_RESULTS, locality = 'local', purpose = 'automatic', project, earlier = [] } = options;
    const { query, scope } = splitQuestion(question);
    if (query.trim() === '' || !(await this.#openForSearch())) return [];

    const within = await this.#within(searchProject(scope, project), locality);
    if (within === null) return [];

    const hits = await questionHits(searchReadings(query, earlier), this.#sources, { purpose, locality, within });
    if (hits.length === 0) return [];

    const chunks = await this.#liveChunks(hits, locality, scope);
    const scores = new Map(hits.map((hit) => [hit.uuid, hit.score]));
    const variety = { diverse: this.#diverse(), perItem: within !== undefined };
    return selectSources(chunks, Math.min(Math.max(1, limit), MAX_RESULTS), variety).map((chunk) => ({
      uuid: chunk.sourceUuid,
      ordinal: chunk.ordinal,
      label: chunk.source.label,
      text: chunk.text,
      score: scores.get(chunk.sourceUuid) ?? 0,
    }));
  }

  get #sources(): HitSources {
    const { graph, embed } = this.#options;
    return {
      ...{ graph, embed, vectors: this.#vectors, profile: this.#profile, chunkers: this.#chunkers },
      savedEmbedding: this.#index.manifest?.embedding ?? this.#profile.embedding,
      scoresAll: this.#options.quickSearch?.() !== true,
    };
  }

  #pieceSize(): number {
    return this.#options.pieceSize?.() ?? 0;
  }

  #diverse(): boolean {
    return this.#options.sourceDiversity?.() ?? true;
  }

  async #within(uuid: string | undefined, locality: Locality): Promise<SearchWithin | null | undefined> {
    return uuid === undefined ? undefined : searchWithin(this.#options.graph, this.#projects, { uuid, locality });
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
   * Live re-read under the requesting model's privacy view: a vector is only
   * a pointer, never permission to show text.
   */
  async #liveChunks(hits: readonly RankedHit[], locality: Locality, scope?: SearchScope): Promise<RagChunk[]> {
    const chunks: RagChunk[] = [];
    const banned = compileBannedTerms(await this.#options.bannedWords());

    for (let i = 0; i < hits.length && chunks.length < LIVE_POOL; i += LIVE_POOL) {
      const batch = hits.slice(i, i + LIVE_POOL);
      const chunker = this.#chunkers[locality];
      const nodes = await this.#options.graph.byUuids(batch.map((hit) => hit.uuid));
      const inScope = nodes.filter((node) => chunker.inScope(node, scope));
      // Only these become results: a hit outside the scope can come back as the child of another one.
      const wanted = new Set(inScope.map(({ uuid }) => uuid?.toLowerCase()));
      const ordinals = batch.filter((hit) => wanted.has(hit.uuid)).map((hit) => [hit.uuid, hit.ordinal] as const);
      const groups = await chunker.sourceGroups(
        await withDirectChildren(this.#options.graph, inScope),
        new Map(ordinals),
      );

      for (const [chunk] of groups) {
        if (chunk && permittedChunk(chunk, banned)) chunks.push(chunk);
      }
    }

    return chunks;
  }

  /**
   * Block references only, for a Bridge chat: the bridge re-reads and
   * re-renders them through its own privacy view. Hits not visible to the
   * requesting model's locality are already left out here.
   */
  async searchRefs(query: string, options: NativeRagSearchOptions): Promise<{ uuid: string; ordinal: number }[]> {
    return toRefs(await this.search(query, options));
  }

  async context(query: string, options: NativeRagContextOptions = {}): Promise<NativeRagContext> {
    return toContext(await this.search(query, { ...options, limit: BROWSER_MODEL_RESULTS }));
  }

  #runSerialized<T>(task: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(() => createWebExclusiveLock(this.#options.locks).runExclusive(NATIVE_RAG_LOCK, task));
    this.#queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async #buildIndex(): Promise<void> {
    await this.#options.ensureGraph();
    const manifest = await this.#index.openForBuild();
    manifest.passStartedAt ??= this.#now();
    const pieces = this.#pieceSize();
    const { content, graph } = this.#options;
    const pageIds = await (content?.pageIds() ?? graph.indexPageIdsComplete());
    await this.#index.keepOnly(new Set(pageIds));
    const outdated = await this.#pagesToIndex(manifest, pageIds);
    manifest.complete = false;
    await this.#indexPages(outdated);
    manifest.complete = true;
    manifest.embedding = this.#profile.embedding;
    manifest.pieces = pieces;
    manifest.checkpoint = manifest.passStartedAt ?? this.#now();
    manifest.passStartedAt = null;
    this.#options.onProgress?.({ phase: 'saving', pages: outdated.length, totalPages: outdated.length });
    await this.#index.write();
  }

  /** Pages an interrupted pass or a privacy change left over; otherwise those edited since the last pass. */
  async #pagesToIndex(manifest: Manifest, pageIds: number[]): Promise<number[]> {
    if (this.#index.isOutdated) return pageIds;

    const unfinished = pageIds.filter(
      (pageId) => manifest.pages[String(pageId)]?.policy !== this.#options.policyUpdatedAt,
    );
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

    for (const node of await this.#options.graph.byUuids([...changed])) {
      if (isPage(node)) pageIds.add(node.id);
      else if (node.pageId !== null) pageIds.add(node.pageId);
    }

    if (pageIds.size === 0) return;

    await this.#indexPages([...pageIds]);
    await this.#index.write();
  }

  /** Re-chunks each page from the live graph (local view, banned words left out) and indexes its fragments. */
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
      policy: this.#options.policyUpdatedAt,
      now: () => this.#now(),
    });
    report();

    for (const [position, pageId] of pageIds.entries()) {
      if (position > 0 && position % GRAPH_CHECK_EVERY_PAGES === 0) await this.#options.ensureGraph();

      const blocks = await this.#options.graph.pageBlocksWithChainsComplete(pageId);
      const chunks = await this.#chunkers.local.chunks(blocks);
      scanned = position + 1;
      const permitted = chunks.filter((chunk) => permittedChunk(chunk, bannedTerms));
      const selected = this.#options.content?.select(blocks, permitted) ?? permitted;
      await pass.add(pageId, withPieces(selected, this.#pieceSize()));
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

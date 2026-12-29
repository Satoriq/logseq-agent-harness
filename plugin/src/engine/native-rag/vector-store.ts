import type { Locality } from '../../../../core/src/policy/privacy-policy.ts';
import type { VectorView } from './vector-views.ts';
import { isRecord, isUuid } from '../../../../core/src/shared/guards.ts';
import { parseJson } from '../../shared/json-utils.ts';
import { embeddingOf } from './fragment-hash.ts';
import { MAX_EXACT_SCORES, packVectors, quickQuery, quickScore, vectorAt } from './packed-vectors.ts';
import type { PackedVectors } from './packed-vectors.ts';
import { decodeFloat16Base64, dotFloat16, encodeFloat16Base64, float16Lookup } from './vector-codec.ts';

/**
 * The RAG index's vectors, held in memory. Parsing shards, decoding float16
 * vectors and scoring a question against every vector are the heavy parts of
 * native RAG, so in the plugin this class runs inside its own worker
 * (`rag-store-worker.ts`) and the plugin frame keeps only page lists and
 * hashes. Tests and non-browser callers use it in-process. It never sees note
 * text: entries are block UUIDs, page ids, fragment numbers, chunk hashes and
 * vectors.
 */

/** Saved with the manifest and every shard; an index of another version is rebuilt. */
export const RAG_STORE_VERSION = 3;

type StoredItem = { uuid: string; ordinal: number; view?: VectorView; hash: string; vector: Uint16Array };

type StoredFragment = Omit<StoredItem, 'vector'>;

/** Fragment n's vector is the packed vector at position n. */
type StoredPage = { shard: number; fragments: readonly StoredFragment[]; vectors: PackedVectors };

/** Old v3 entries lack a view and are treated as local until re-rendered. */
type StoredEntry = { uuid: string; pageId: number; ordinal: number; view?: VectorView; hash: string; vector: string };

/** What the indexer keeps about a page: where it is stored and its fragments, without vectors. */
export type RagPageMeta = { pageId: number; uuids: string[]; hashes: string[] };

/** A fragment to store: a new vector, or null to keep the vector this page already has for that hash. */
export type RagStoreItem = {
  uuid: string;
  ordinal: number;
  view?: VectorView;
  hash: string;
  vector: Uint16Array | null;
};

/** The best-scoring fragment of one block. */
export type RagVectorHit = { hash?: string; uuid: string; ordinal: number; score: number };

/** The only pages and blocks a search looks at: what belongs to a project. */
export type SearchWithin = { pageIds: ReadonlySet<number>; uuids: ReadonlySet<string> };

/** The only blocks of one page that a search looks at. An empty set leaves the page out. */
export type LimitedPage = { pageId: number; uuids: ReadonlySet<string> };

/** Limits a search to a project, to vectors made in one way, or to a part of a page; without a limit it covers everything. */
export type SearchLimits = {
  minScore?: number;
  locality?: Locality;
  within?: SearchWithin | undefined;
  limitedPage?: LimitedPage | undefined;
  embedding?: number | undefined;
};

/** One stored shard, and the pages the manifest assigns to it. */
export type RagShardSource = { shard: number; raw: string | undefined; dims: number; pageIds: readonly number[] };

/** The entries of a stored shard; none for a missing or damaged one. */
function storedEntries(raw: string | undefined): unknown[] {
  const parsed = raw === undefined ? null : parseJson(raw);
  return isRecord(parsed) && Array.isArray(parsed.entries) ? (parsed.entries as unknown[]) : [];
}

function isStoredEntry(value: unknown): value is StoredEntry {
  return (
    isRecord(value) &&
    typeof value.uuid === 'string' &&
    isUuid(value.uuid) &&
    Number.isSafeInteger(value.pageId) &&
    Number.isSafeInteger(value.ordinal) &&
    typeof value.hash === 'string'
  );
}

type BlockIds = Pick<ReadonlySet<string>, 'has'>;

const EVERY_BLOCK: BlockIds = { has: () => true };

/** Which blocks of a page a search looks at. */
function searchedBlocks(pageId: number, { within, limitedPage }: SearchLimits): BlockIds {
  if (pageId === limitedPage?.pageId) return limitedPage.uuids;

  return !within || within.pageIds.has(pageId) ? EVERY_BLOCK : within.uuids;
}

function permittedView(view: VectorView | undefined, locality: Locality = 'local'): boolean {
  return view === 'both' || view === locality;
}

type FragmentVisitor = (page: StoredPage, position: number, visit: number) => void;

function storedPage(shard: number, items: readonly StoredItem[]): StoredPage {
  return {
    shard,
    fragments: items.map(({ uuid, ordinal, hash, view = 'local' }) => ({ uuid, ordinal, hash, view })),
    vectors: packVectors(items.map((item) => item.vector)),
  };
}

export class RagVectorStore {
  #pages = new Map<number, StoredPage>();

  clear(): void {
    this.#pages.clear();
  }

  /**
   * Adds the entries of one stored shard that belong to `pageIds` (the pages
   * the manifest assigns to this shard) and returns what was loaded per page.
   * A damaged shard or entry is skipped; the indexer compares the counts with
   * its manifest and indexes such a page again.
   */
  loadShard({ shard, raw, dims, pageIds }: RagShardSource): RagPageMeta[] {
    const wanted = new Set(pageIds);
    const loaded = new Map<number, StoredItem[]>();

    for (const entry of storedEntries(raw)) {
      if (!isStoredEntry(entry) || !wanted.has(entry.pageId)) continue;

      const vector = decodeFloat16Base64(entry.vector, dims);
      if (!vector) continue;

      const items = loaded.get(entry.pageId) ?? [];
      // Old shards were rendered for local models only. Never grant cloud access by default.
      const view = entry.view === 'both' || entry.view === 'cloud' ? entry.view : 'local';
      items.push({ uuid: entry.uuid.toLowerCase(), ordinal: entry.ordinal, hash: entry.hash, view, vector });
      loaded.set(entry.pageId, items);
    }

    for (const [pageId, items] of loaded) this.#pages.set(pageId, storedPage(shard, items));

    return [...loaded.keys()].map((pageId) => this.#meta(pageId));
  }

  /** Replaces a page's fragments. A null vector reuses the page's previous vector with that hash. */
  setPage(pageId: number, shard: number, items: readonly RagStoreItem[]): void {
    const page = this.#pages.get(pageId);
    const previous = new Map(
      page?.fragments.map((fragment, position) => [fragment.hash, vectorAt(page.vectors, position)]),
    );
    const storedItems = items.map((item) => {
      const vector = item.vector ?? previous.get(item.hash);
      if (!vector) throw new Error('Native RAG store has no earlier vector to reuse for this fragment.');

      return { uuid: item.uuid, ordinal: item.ordinal, hash: item.hash, view: item.view ?? 'local', vector };
    });
    if (storedItems.length === 0) this.#pages.delete(pageId);
    else this.#pages.set(pageId, storedPage(shard, storedItems));
  }

  removePage(pageId: number): void {
    this.#pages.delete(pageId);
  }

  /** The stored form of one shard, or null when no page uses it any more. */
  serialize(shard: number, dims: number): string | null {
    const entries: StoredEntry[] = [];

    for (const [pageId, page] of this.#pages) {
      if (page.shard !== shard) continue;

      for (const [position, fragment] of page.fragments.entries()) {
        entries.push({ ...fragment, pageId, vector: encodeFloat16Base64(vectorAt(page.vectors, position)) });
      }
    }

    return entries.length === 0 ? null : JSON.stringify({ version: RAG_STORE_VERSION, dims, entries });
  }

  /**
   * Each block's best fragment, highest score first. In a large index a quick
   * look at every vector picks the ones that get an exact score.
   */
  search(query: Float32Array, limit: number, limits: SearchLimits = {}): RagVectorHit[] {
    const table = float16Lookup();
    const isClose = limit > MAX_EXACT_SCORES ? () => true : this.#closeVectors(query, limits);
    const best = new Map<string, RagVectorHit>();

    this.#eachFragment(query.length, limits, (page, position, visit) => {
      if (!isClose(visit)) return;

      const score = dotFloat16(vectorAt(page.vectors, position), query, table);
      const fragment = page.fragments[position];
      if (!fragment || !Number.isFinite(score) || score < (limits.minScore ?? -Infinity)) return;

      const { uuid, ordinal } = fragment;

      if (score > (best.get(uuid)?.score ?? Number.NEGATIVE_INFINITY)) {
        best.set(uuid, { uuid, ordinal, score, hash: fragment.hash });
      }
    });

    return [...best.values()]
      .sort((first, second) => second.score - first.score || first.uuid.localeCompare(second.uuid))
      .slice(0, Math.max(0, limit));
  }

  /** Stored fragments in all pages (for tests and status). */
  size(): number {
    let total = 0;
    for (const page of this.#pages.values()) total += page.fragments.length;
    return total;
  }

  #meta(pageId: number): RagPageMeta {
    const fragments = this.#pages.get(pageId)?.fragments ?? [];
    return { pageId, uuids: fragments.map(({ uuid }) => uuid), hashes: fragments.map(({ hash }) => hash) };
  }

  /** Visits what a search may look at, always in the same order, and returns how many there were. */
  #eachFragment(dims: number, limits: SearchLimits, visit: FragmentVisitor): number {
    const { embedding, locality } = limits;
    let visits = 0;

    for (const [pageId, page] of this.#pages) {
      if (page.vectors.dims !== dims) continue;

      const searched = searchedBlocks(pageId, limits);

      for (let position = 0; position < page.fragments.length; position += 1) {
        const fragment = page.fragments[position];
        if (!fragment || !searched.has(fragment.uuid)) continue;
        // Exclude before both the approximate shortlist and the final top-k cutoff.
        if (!permittedView(fragment.view, locality)) continue;
        if (embedding !== undefined && embeddingOf(fragment.hash) !== embedding) continue;

        visit(page, position, visits);
        visits += 1;
      }
    }

    return visits;
  }

  /** Says for each visit whether that vector is close enough to the question to get an exact score. */
  #closeVectors(query: Float32Array, limits: SearchLimits): (visit: number) => boolean {
    const count = this.#eachFragment(query.length, limits, () => undefined);
    if (count <= MAX_EXACT_SCORES) return () => true;

    const quick = quickQuery(query);
    const scores = new Int32Array(count);
    this.#eachFragment(query.length, limits, (page, position, visit) => {
      scores[visit] = quickScore(page.vectors, position, quick);
    });
    const lowest = scores.slice().sort()[count - MAX_EXACT_SCORES] ?? 0;
    return (visit) => (scores[visit] ?? lowest) >= lowest;
  }
}

/**
 * What the indexer needs from a vector store, asynchronously so it can live in
 * a worker. `generation` changes when the store's memory was lost (its worker
 * restarted); the indexer then loads its shards again.
 */
export interface RagVectorStorePort {
  readonly generation: number;
  clear(): Promise<void>;
  loadShard(source: RagShardSource): Promise<RagPageMeta[]>;
  setPage(pageId: number, shard: number, items: readonly RagStoreItem[]): Promise<void>;
  removePage(pageId: number): Promise<void>;
  serialize(shard: number, dims: number): Promise<string | null>;
  search(query: Float32Array, limit: number, limits?: SearchLimits): Promise<RagVectorHit[]>;
  /** Frees this graph's vectors (when the active graph changes). */
  dispose(): Promise<void>;
}

/** The result as a promise, with a thrown error as a rejection, like a worker call. */
function settled<Result>(operation: () => Result): Promise<Result> {
  return new Promise((resolve) => resolve(operation()));
}

/** The store in the calling thread: for tests and environments without workers. */
export function inProcessRagVectorStore(store = new RagVectorStore()): RagVectorStorePort {
  return {
    generation: 0,
    clear: () => settled(() => store.clear()),
    loadShard: (source) => settled(() => store.loadShard(source)),
    setPage: (pageId, shard, items) => settled(() => store.setPage(pageId, shard, items)),
    removePage: (pageId) => settled(() => store.removePage(pageId)),
    serialize: (shard, dims) => settled(() => store.serialize(shard, dims)),
    search: (query, limit, limits) => settled(() => store.search(query, limit, limits)),
    dispose: () => settled(() => store.clear()),
  };
}

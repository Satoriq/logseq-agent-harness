import { NORMAL_SEARCH, type HybridSettings } from '../../../../core/src/contracts/search-settings.ts';
import type { RagChunk } from '../../../../core/src/rag/rag-chunker.ts';
import { weakWordIds } from './lexical-cutoff.ts';
import { liveChunks, type LiveChunkSources, type LiveChunkOptions } from './live-chunks.ts';
import { selectSources, type SourceVariety } from './source-selection.ts';
import type { NativeRagResult } from './result-types.ts';
import type { Rankings } from './question-hits.ts';

// Each list votes once per UUID. Raw embedding similarities and BM25F scores have different units.
const RRF_K = 10;

function vote(index: number) {
  return 1 / (RRF_K + index + 1);
}

type RankedChunk<T = RagChunk> = { chunk: T; score: number };

/** Take each quota before deduplication. An overlap consumes a position in both lists. */
export function combineResults<T extends Pick<RagChunk, 'sourceUuid'>>(
  first: RankedChunk<T>[],
  vectors: RankedChunk<T>[],
) {
  const shown = new Set(first.map(({ chunk }) => chunk.sourceUuid));
  return [...first, ...vectors.filter(({ chunk }) => !shown.has(chunk.sourceUuid))];
}

/** Both lists have passed the live visibility check. Only their positions contribute. */
export function reciprocalRankFusion<T extends Pick<RagChunk, 'sourceUuid'>>(
  words: RankedChunk<T>[],
  vectors: RankedChunk<T>[],
): RankedChunk<T>[] {
  const merged = new Map<string, RankedChunk<T>>();

  for (const list of [words, vectors]) {
    for (const [i, { chunk }] of list.entries()) {
      const previous = merged.get(chunk.sourceUuid);
      merged.set(chunk.sourceUuid, { chunk: previous?.chunk ?? chunk, score: (previous?.score ?? 0) + vote(i) });
    }
  }

  return [...merged.values()].sort((a, b) => b.score - a.score || a.chunk.sourceUuid.localeCompare(b.chunk.sourceUuid));
}

type Selection = LiveChunkOptions &
  Partial<HybridSettings> & { variety: SourceVariety; bm25Cutoff?: number | undefined };

export async function selectRankedChunks(
  rankings: Rankings,
  sources: LiveChunkSources,
  options: Selection,
): Promise<NativeRagResult[]> {
  const selected = await rankChunks(rankings, sources, options);
  return selected.map(({ chunk, score }) => ({
    uuid: chunk.sourceUuid,
    ordinal: chunk.ordinal,
    label: chunk.source.label,
    text: chunk.text,
    score,
  }));
}

function candidateCount(limit: number, available: number) {
  return limit === 0 ? available : Math.min(limit, available);
}

async function rankChunks(
  { vectors, words }: Rankings,
  sources: LiveChunkSources,
  options: Selection,
): Promise<RankedChunk[]> {
  const {
    limit,
    variety,
    hybridWords: wordLimit = NORMAL_SEARCH.hybridWords,
    hybridVectors: vectorLimit = NORMAL_SEARCH.hybridVectors,
  } = options;

  const live = async (hits: typeof vectors, count: number): Promise<RankedChunk[]> => {
    if (!hits.length) return [];

    const chunks = await liveChunks(hits, sources, { ...options, limit: count });
    const scores = new Map(hits.map((hit) => [hit.uuid, hit.score]));
    return chunks.map((chunk) => ({ chunk, score: scores.get(chunk.sourceUuid) ?? 0 }));
  };

  const hybrid = words !== undefined;
  const wordList = words ?? [];
  const hybridWords = candidateCount(wordLimit, wordList.length);
  const hybridVectors = candidateCount(vectorLimit, vectors.length);
  const [lexicalHits, semanticHits] = await Promise.all([
    live(wordList, hybridWords),
    live(vectors, hybrid ? hybridVectors : limit),
  ]);
  // Live reads can return a whole batch. Apply quotas after visibility checks and before voting.
  const lexical = lexicalHits.slice(0, hybridWords);
  const semantic = hybrid ? semanticHits.slice(0, hybridVectors) : semanticHits;
  if (hybrid && !options.rrf) return combineResults(lexical, semantic);

  const ranked = hybrid ? reciprocalRankFusion(lexical, semantic) : semantic;
  const ids = (list: RankedChunk[]) => list.map(({ chunk }) => chunk.sourceUuid);
  const weak = weakWordIds(wordList, { lexical: ids(lexical), vectors: ids(semantic) }, options.bm25Cutoff);
  const qualified = ranked.filter(({ chunk }) => !weak.has(chunk.sourceUuid));
  const scores = new Map(qualified.map(({ chunk, score }) => [chunk, score]));
  const selected = selectSources(
    qualified.map(({ chunk }) => chunk),
    hybrid ? (options.rrfLimit ?? NORMAL_SEARCH.rrfLimit) : limit,
    variety,
  );
  return selected.map((chunk) => ({ chunk, score: scores.get(chunk) ?? 0 }));
}

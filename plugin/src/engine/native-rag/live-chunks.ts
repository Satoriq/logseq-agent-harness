import { wordQuery, scoreOfText } from '../../../../core/src/tools/word-search.ts';
import { compileBannedTerms, matchedTerms, type BannedTerm } from '../../../../core/src/policy/banned-words.ts';
import type { GNode } from '../../../../core/src/graph/graph-entities.ts';
import type { RagChunk, RagChunker } from '../../../../core/src/rag/rag-chunker.ts';
import type { SearchScope } from '../../../../core/src/tools/search-scope.ts';
import type { SdkGraphPort } from '../sdk-graph/index.ts';
import { withDirectChildren } from './found-blocks.ts';
import type { IndexedContent } from './index.ts';
import { embeddingOf, fragmentHash } from './fragment-hash.ts';
import type { RankedHit } from './hit-ranking.ts';

/** How many hits are read at once, and how many readable ones there are to choose from. */
const LIVE_POOL = 12;

export type LiveChunkSources = {
  content?: IndexedContent | undefined;
  graph: SdkGraphPort;
  /** Renders through the privacy view of the model that asks. */
  chunker: RagChunker;
  bannedWords: () => Promise<readonly string[]>;
};

export type LiveChunkOptions = {
  /** How many results the search wants. */
  limit: number;
  scope: SearchScope | undefined;
  /** Whether this search may show a block at all; every one by default. */
  finds?: ((node: GNode) => boolean) | undefined;
};

// Metadata can be clipped before the end of the separately displayed citation label.
export function permittedChunk(chunk: RagChunk, terms: readonly BannedTerm[]): boolean {
  return matchedTerms(chunk.text, terms).length === 0 && matchedTerms(chunk.source.label, terms).length === 0;
}

/** A visible parent may still have an old vector that used a now-private child. */
function matchesLiveVector(
  hash: string,
  chunk: RagChunk,
  { node, content }: { node: GNode; content: IndexedContent | undefined },
): boolean {
  const embedding = embeddingOf(hash);
  if (fragmentHash(chunk, embedding) === hash) return true;

  // Short note pieces and pictures have their own hashes.
  return content?.select([node], [chunk]).some((piece) => fragmentHash(piece, embedding) === hash) ?? false;
}

async function readHits(
  hits: readonly RankedHit[],
  { graph, chunker, content }: LiveChunkSources,
  { scope, finds = () => true }: LiveChunkOptions,
): Promise<RagChunk[]> {
  const nodes = await graph.byUuids(hits.map((hit) => hit.uuid));
  const inScope = nodes.filter((node) => finds(node) && chunker.inScope(node, scope));
  // Only these become results: a hit outside the scope can come back as the child of another one.
  const wanted = new Map(inScope.map((node) => [node.uuid?.toLowerCase(), node]));
  const ordinals = hits.filter((hit) => wanted.has(hit.uuid)).map((hit) => [hit.uuid, hit.ordinal] as const);
  const groups = await chunker.sourceGroups(await withDirectChildren(graph, inScope), new Map(ordinals));
  const byUuid = new Map(hits.map((hit) => [hit.uuid, hit]));
  return groups.flatMap((group) => {
    const first = group[0];
    if (!first) return [];

    const hit = byUuid.get(first.sourceUuid);
    const node = wanted.get(first.sourceUuid);
    if (!hit || !node || (hit.hash && !matchesLiveVector(hit.hash, first, { node, content }))) return [];

    const text = hit.lexicalQuery;
    if (!text || group.length < 2) return first;

    const query = wordQuery(text);
    return group.reduce((best, chunk) =>
      scoreOfText(query, chunk.longBody ?? chunk.text).total > scoreOfText(query, best.longBody ?? best.text).total
        ? chunk
        : best,
    );
  });
}

/**
 * Live re-read under the requesting model's privacy view: a vector is only
 * a pointer, never permission to show text.
 */
export async function liveChunks(
  hits: readonly RankedHit[],
  sources: LiveChunkSources,
  options: LiveChunkOptions,
): Promise<RagChunk[]> {
  const chunks: RagChunk[] = [];
  const banned = compileBannedTerms(await sources.bannedWords());
  const poolSize = Math.max(LIVE_POOL, options.limit);

  for (let i = 0; i < hits.length && chunks.length < poolSize; i += LIVE_POOL) {
    const read = await readHits(hits.slice(i, i + LIVE_POOL), sources, options);
    chunks.push(...read.filter((chunk) => permittedChunk(chunk, banned)));
  }

  return chunks;
}

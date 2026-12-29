import type { WordHit } from '../lexical/bm25.ts';
import { lexical } from '../lexical/service.ts';
import { SCORED_CANDIDATES } from '../../../../core/src/contracts/found-notes.ts';
import type { Locality } from '../../../../core/src/policy/privacy-policy.ts';
import type { RagChunker } from '../../../../core/src/rag/rag-chunker.ts';
import type { SdkGraphPort } from '../sdk-graph/index.ts';
import type { EmbeddingProfile } from './embedding-profiles.ts';
import { exactMatches, NO_EXACT_MATCHES, relatedHits } from './hit-ranking.ts';
import type { RankedHit } from './hit-ranking.ts';
import { mergeReadings, searchReadings } from './source-selection.ts';
import type { LimitedPage, RagVectorHit, RagVectorStorePort, SearchWithin } from './vector-store.ts';

export type HitSources = {
  graph: SdkGraphPort;
  vectors: RagVectorStorePort;
  profile: EmbeddingProfile;
  /** How the vectors of the last complete build were made. */
  savedEmbedding: number;
  embed: (texts: readonly string[]) => Promise<number[][]>;
  chunkers: Readonly<Record<Locality, RagChunker>>;
};

export type HitOptions = {
  /** The lowest vector score at which a block counts as related. */
  minScore: number;
  lexicalPolicy?: string | undefined;
  locality: Locality;
  within: SearchWithin | undefined;
  /** The page with the saved chats, when this search may use only a part of it, or nothing. */
  limitedPage: LimitedPage | undefined;
};

/** The best score of each block, from searches that each looked at other vectors. */
function mergeHits(searches: readonly RagVectorHit[][]): RagVectorHit[] {
  const best = new Map<string, RagVectorHit>();

  for (const hit of searches.flat()) {
    if (hit.score > (best.get(hit.uuid)?.score ?? Number.NEGATIVE_INFINITY)) best.set(hit.uuid, hit);
  }

  return [...best.values()].sort((first, second) => second.score - first.score);
}

/** The vector hits of each reading, best first. */
async function vectorHits(
  readings: readonly string[],
  { vectors, profile, savedEmbedding, embed }: HitSources,
  { within, limitedPage, locality, minScore }: HitOptions,
): Promise<RagVectorHit[][]> {
  // An older index holds vectors of both kinds until its next build ends; each kind has its own question form.
  const isMixed = savedEmbedding !== profile.embedding;
  const forms = isMixed ? [savedEmbedding, profile.embedding] : [profile.embedding];
  const queries = await embed(readings.flatMap((reading) => forms.map((form) => profile.query(reading, form))));

  const search = async (query: number[] | undefined, embedding: number | undefined): Promise<RagVectorHit[]> => {
    if (!query) throw new Error('Native RAG embedding returned no query vector.');

    // The vector store (a worker in the plugin) scores the vectors and returns each block's best fragment.
    // Hybrid quotas apply only after live visibility checks. Do not truncate the qualifying set here.
    const limit = profile.matchesExactWords ? Number.MAX_SAFE_INTEGER : SCORED_CANDIDATES;
    return vectors.search(Float32Array.from(query), limit, {
      within,
      limitedPage,
      locality,
      embedding,
      minScore,
    });
  };

  return Promise.all(
    readings.map(async (_reading, index) => {
      const searches = forms.map((form, offset) =>
        search(queries[index * forms.length + offset], isMixed ? form : undefined),
      );
      return mergeHits(await Promise.all(searches));
    }),
  );
}

export type Rankings = { vectors: RankedHit[]; words?: RankedHit[] | undefined };

function wordHits(matches: WordHit[][], readings: string[]) {
  return mergeReadings(
    matches.map((list, i) =>
      list.map(({ uuid, score, heading, phrase }) => ({
        uuid,
        ordinal: 0,
        lexicalQuery: readings[i] ?? '',
        score,
        exactText: heading || phrase,
      })),
    ),
  );
}

export async function questionHits(question: string, sources: HitSources, options: HitOptions): Promise<Rankings> {
  const { graph, profile, chunkers } = sources;
  const { minScore, locality, within, lexicalPolicy } = options;
  const readings = searchReadings(question).map((reading) => reading.trim());
  const name = graph.graph;
  const pending = vectorHits(readings, sources, options);

  if (lexicalPolicy && !within && name) {
    const [hits, matches] = await Promise.all([
      pending,
      Promise.all(
        readings.map((query) =>
          lexical.search({
            query,
            locality,
            limit: Number.MAX_SAFE_INTEGER,
            graph: name,
            policyKey: lexicalPolicy,
          }),
        ),
      ),
    ]);
    const vectors = mergeReadings(hits.map((list) => list.filter((hit) => hit.score >= minScore)));
    // A pending rebuild must not replace privacy-filtered BM25F with graph-wide frequency counts.
    if (!matches.every((list) => list !== null)) return { vectors, words: [] };

    return {
      vectors,
      words: wordHits(matches, readings),
    };
  }

  // Scoped searches and providers without a compatible lexical view cannot use the full-graph word ranking.
  const [hits, fallback] = await Promise.all([
    pending,
    Promise.all(
      readings.map(async (reading) =>
        profile.matchesExactWords
          ? exactMatches(reading, graph, { chunker: chunkers[locality], within })
          : NO_EXACT_MATCHES,
      ),
    ),
  ]);
  return {
    vectors: mergeReadings(hits.map((found, i) => relatedHits(found, fallback[i] ?? NO_EXACT_MATCHES, minScore))),
  };
}

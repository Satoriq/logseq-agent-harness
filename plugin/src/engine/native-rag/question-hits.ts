import type { Locality } from '../../../../core/src/policy/privacy-policy.ts';
import type { RagChunker } from '../../../../core/src/rag/rag-chunker.ts';
import type { SdkGraphPort } from '../sdk-graph/index.ts';
import type { EmbeddingProfile } from './embedding-profiles.ts';
import { exactMatches, NO_EXACT_MATCHES, relatedHits } from './hit-ranking.ts';
import type { RankedHit } from './hit-ranking.ts';
import type { RagSearchPurpose } from './native-rag-constants.ts';
import { mergeReadings } from './source-selection.ts';
import type { RagVectorHit, RagVectorStorePort, SearchWithin } from './vector-store.ts';

/** Vector hits scored per question, so exact matches can find their block's score among them. */
const SCORED_CANDIDATES = 200;

export type HitSources = {
  graph: SdkGraphPort;
  vectors: RagVectorStorePort;
  profile: EmbeddingProfile;
  /** How the vectors of the last complete build were made. */
  savedEmbedding: number;
  /** Every vector gets an exact score, without the quick look first. */
  scoresAll: boolean;
  embed: (texts: readonly string[]) => Promise<number[][]>;
  chunkers: Readonly<Record<Locality, RagChunker>>;
};

export type HitOptions = { purpose: RagSearchPurpose; locality: Locality; within: SearchWithin | undefined };

/** The best score of each block, from searches that each looked at other vectors. */
function mergeHits(searches: readonly RagVectorHit[][]): RagVectorHit[] {
  const best = new Map<string, RagVectorHit>();

  for (const hit of searches.flat()) {
    if (hit.score > (best.get(hit.uuid)?.score ?? Number.NEGATIVE_INFINITY)) best.set(hit.uuid, hit);
  }

  return [...best.values()].sort((first, second) => second.score - first.score).slice(0, SCORED_CANDIDATES);
}

/** The vector hits of each reading, best first. */
async function vectorHits(
  readings: readonly string[],
  { vectors, profile, savedEmbedding, scoresAll, embed }: HitSources,
  within: SearchWithin | undefined,
): Promise<RagVectorHit[][]> {
  // An older index holds vectors of both kinds until its next build ends; each kind has its own question form.
  const isMixed = savedEmbedding !== profile.embedding;
  const forms = isMixed ? [savedEmbedding, profile.embedding] : [profile.embedding];
  const queries = await embed(readings.flatMap((reading) => forms.map((form) => profile.query(reading, form))));

  const search = async (query: number[] | undefined, embedding: number | undefined): Promise<RagVectorHit[]> => {
    if (!query) throw new Error('Native RAG embedding returned no query vector.');

    // The vector store (a worker in the plugin) scores the vectors and returns each block's best fragment.
    return vectors.search(Float32Array.from(query), SCORED_CANDIDATES, { within, embedding, scoresAll });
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

/**
 * The blocks related to a question in any of its readings, best first: vector hits, lifted by exact words. The model embeds
 * every reading in one job while the graph looks the words up, so neither waits for the other.
 */
export async function questionHits(
  questions: readonly string[],
  sources: HitSources,
  options: HitOptions,
): Promise<RankedHit[]> {
  const { graph, profile, chunkers } = sources;
  const { purpose, locality, within } = options;
  const readings = questions.map((reading) => reading.trim());
  const [hits, exact] = await Promise.all([
    vectorHits(readings, sources, within),
    profile.matchesExactWords
      ? Promise.all(readings.map((reading) => exactMatches(reading, graph, { chunker: chunkers[locality], within })))
      : [],
  ]);
  const groups = hits.map((found, index) =>
    relatedHits(found, exact[index] ?? NO_EXACT_MATCHES, profile.minScore[purpose]),
  );
  return mergeReadings(groups);
}

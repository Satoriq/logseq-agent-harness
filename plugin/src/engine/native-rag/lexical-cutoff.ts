import type { RankedHit } from './hit-ranking.ts';

export const MIN_RELATIVE_SCORE = 0.3;

type Candidate = Pick<RankedHit, 'uuid' | 'score' | 'lexicalQuery' | 'exactText'>;

/** Compare only visible candidates inside the quotas. Each reading has its own BM25F scale. */
export function weakWordIds(
  words: readonly Candidate[],
  lists: { lexical: readonly string[]; vectors: readonly string[] },
  cutoff = MIN_RELATIVE_SCORE,
) {
  const visible = new Set(lists.lexical);
  const semantic = new Set(lists.vectors);
  const candidates = words.filter(({ uuid }) => visible.has(uuid));
  const best = new Map<string | undefined, number>();

  for (const { lexicalQuery, score } of candidates) {
    best.set(lexicalQuery, Math.max(score, best.get(lexicalQuery) ?? 0));
  }

  const weak = new Set<string>();

  for (const { uuid, lexicalQuery, score, exactText } of candidates) {
    if (exactText || semantic.has(uuid)) continue;

    if (score < cutoff * (best.get(lexicalQuery) ?? 0)) weak.add(uuid);
  }

  return weak;
}

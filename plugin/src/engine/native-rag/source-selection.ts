import type { RagChunk } from '../../../../core/src/rag/rag-chunker.ts';
import type { RankedHit } from './hit-ranking.ts';

const REPEAT_COST = 3;
const OVERLAP_COST = 5;
const TERMS = /[\p{L}\p{N}]{3,}/gu;
const TWO_READINGS = /^(.{3,150}?)\s+(?:vs\.?|versus|or|compared with|compared to)\s+(.{3,150}?)\??$/iu;

/** Always retain the user's original query. Additional readings use only words the user supplied. */
export function searchReadings(query: string): string[] {
  const comparison = TWO_READINGS.exec(query);
  if (!comparison) return [query];

  const sides = comparison
    .slice(1)
    .map((part) => part.trim())
    .filter(Boolean);
  return [...new Set([query, ...sides])];
}

/** Interleave independent rankings without counting a repeated block twice. */
export function mergeReadings(groups: readonly RankedHit[][]): RankedHit[] {
  const unique = new Map<string, RankedHit>();
  const length = Math.max(...groups.map((group) => group.length));

  for (let index = 0; index < length; index += 1) {
    for (const group of groups) {
      const hit = group[index];
      if (hit && !unique.has(hit.uuid)) unique.set(hit.uuid, hit);
    }
  }

  return [...unique.values()];
}

function overlap(words: Set<string>, seen: Set<string>): number {
  let count = 0;
  for (const word of words) if (seen.has(word)) count += 1;
  return count / Math.max(1, words.size);
}

export type SourceVariety = {
  diverse: boolean;
  /** A project keeps all its meetings on one page, so there each meeting counts as a source of its own. */
  perItem?: boolean;
  /** The same for this one page, such as the page with all saved chats. */
  itemPage?: number | undefined;
};

/** Rerank only live, approved matches. Preserve the first hit and penalize repetition in rank positions. */
export function selectSources(
  chunks: readonly RagChunk[],
  limit: number,
  { diverse, perItem = false, itemPage }: SourceVariety,
): RagChunk[] {
  if (!diverse) return chunks.slice(0, limit);

  const pool = chunks.map((chunk, rank) => ({
    chunk,
    rank,
    words: new Set(chunk.text.toLowerCase().match(TERMS) ?? []),
  }));
  const selected: RagChunk[] = [];
  const seen = new Set<string>();
  const origin = ({ itemId, pageId }: RagChunk): number => (perItem || pageId === itemPage ? itemId : pageId);
  const used = new Set<number>();
  const cost = ({ chunk, rank, words }: (typeof pool)[number]) =>
    rank + (used.has(origin(chunk)) ? REPEAT_COST : 0) + OVERLAP_COST * overlap(words, seen);

  while (pool.length && selected.length < limit) {
    const best = pool.reduce((a, b) => (cost(b) < cost(a) ? b : a));
    selected.push(best.chunk);
    used.add(origin(best.chunk));
    for (const word of best.words) seen.add(word);
    pool.splice(pool.indexOf(best), 1);
  }

  return selected;
}

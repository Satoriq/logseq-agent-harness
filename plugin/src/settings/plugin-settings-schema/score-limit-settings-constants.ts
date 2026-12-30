import type { RagSearchPurpose } from '../../engine/native-rag/native-rag-constants.ts';
import type { SettingText } from './settings-text-constants.ts';

export const SCORE_LIMIT_KEY = {
  automatic: 'scoreLimitGemmaAutomatic',
  requested: 'scoreLimitGemmaRequested',
  bm25: 'scoreLimitBm25',
} as const satisfies Record<RagSearchPurpose | 'bm25', string>;

export type ScoreLimitKey = (typeof SCORE_LIMIT_KEY)[keyof typeof SCORE_LIMIT_KEY];

export const SCORE_LIMIT_RANGE = { min: 0, max: 1 } as const;

const DECIMALS = 2;

export const formatScore = (score: number): string => score.toFixed(DECIMALS);

/** What the evals of 2026-12-24 say about EmbeddingGemma 2's scale; the numbers behind it are in the decisions log. */
const MEASURED = { stricter: 0.72, missesMany: 0.74 } as const;

export const SCORE_LIMIT_TEXT = {
  automatic: (recommended: number): SettingText => [
    'Similarity threshold: automatic notes',
    `Search scores every note from 0 to 1 by how well it fits your message, and adds only notes at or above this threshold. Recommended: ${formatScore(recommended)}. If unrelated notes show up under Sources, try ${formatScore(MEASURED.stricter)}. From ${formatScore(MEASURED.missesMany)} on, many good notes are missed too. Counts from your next message; the index stays as it is.`,
  ],
  requested: (recommended: number): SettingText => [
    "Similarity threshold: model's own searches",
    `The same for searches that the model makes itself. It can be lower: the model chose to look, and leaves out what does not fit. Recommended: ${formatScore(recommended)}. Lower values include more weak matches.`,
  ],
  bm25: (recommended: number): SettingText => [
    'BM25F relevance cutoff',
    `In fused searches, keep word matches scoring at least this fraction of the best visible BM25F score. Default ${formatScore(recommended)} (30%). Exact headings, phrase matches and qualifying Gemma results stay. Enter 0 to disable filtering or 1 for the top score only.`,
  ],
  unusable: (typed: string): string =>
    `"${typed}" is not a similarity threshold. Use a number from ${SCORE_LIMIT_RANGE.min} to ${SCORE_LIMIT_RANGE.max}, such as 0.5. Until then the recommended threshold counts.`,
} as const;

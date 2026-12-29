import type { NativeRagContext } from './index.ts';

export const NATIVE_RAG_QUERY_INSTRUCTION = 'Given a question, retrieve relevant passages from the Logseq graph.';

/** No note matched the question, so the model gets no note text. */
export const NO_NOTES_FOUND: NativeRagContext = { text: '', sources: [], passages: [] };

/**
 * The lowest vector score (normalized dot product, Qwen3-Embedding-0.6B) at
 * which a note counts as related, unless the user sets another one in the settings.
 * Notes added to a question automatically need a clear match; a model's own
 * `search_knowledge` call gets looser matches too, because it chose to look.
 *
 * Measured 2026-12-24 on 957 English example notes, 290 questions and 73
 * off-topic messages: scores of right and unrelated notes overlap, so every
 * limit is a trade. 0.45 finds 88 % of the wanted notes, and 66 % of off-topic
 * messages get notes; 0.50 finds 80 %, with 38 %; 0.55 finds 66 %, with 12 %.
 * Unrelated scores rise with the size of the graph, right ones do not. For
 * requested searches nothing is lost up to 0.40.
 */
export const RAG_MIN_SCORE = { automatic: 0.45, requested: 0.4 } as const;

/** Why notes are searched: added to a question automatically, or requested by a model. */
export type RagSearchPurpose = keyof typeof RAG_MIN_SCORE;

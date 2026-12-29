import { PICTURE_TOKENS } from '../gpu/search-models.ts';
import { NATIVE_RAG_QUERY_INSTRUCTION, RAG_MIN_SCORE } from './native-rag-constants.ts';
import type { RagSearchPurpose } from './native-rag-constants.ts';

/** The lowest score at which a note counts as related, by why notes are searched. */
export type MinScores = Readonly<Record<RagSearchPurpose, number>>;

/**
 * How one index talks to its embedding model. Vectors of different models can't be compared, so each
 * index has its own folder.
 */
export type EmbeddingProfile = {
  /** Saved with the index; an index made with another name counts as absent. */
  model: string;
  /** How its vectors are made. A higher number than the saved one means they are worth making again. */
  embedding: number;
  /** Everything stored under this prefix belongs to this index. */
  storagePrefix: string;
  /** `savedEmbedding` is how the index's vectors were made: a question must be embedded the same way. */
  query: (question: string, savedEmbedding: number) => string;
  document: (text: string) => string;
  minScore: MinScores;
  /** Exact words can lift a note, but a picture's file name says nothing about what it shows. */
  matchesExactWords: boolean;
};

/** An index saved before this was tracked. */
export const FIRST_EMBEDDING = 1;

const gemmaQuery = (question: string): string => `task: search result | query: ${question}`;

/** Qwen's own markers: note text must not be able to add one. */
const QWEN_MARKER = /<\|[\w-]{1,40}\|>/gu;
const QWEN_END = '<|endoftext|>';

/**
 * Qwen3-Embedding reads a text's vector from its end token, which this ONNX copy's tokenizer doesn't add.
 * Measured 2026-12-22 on 13 questions with a match among 12 notes: 12 found the right note first with it, 7 without.
 */
function withQwenEnd(text: string): string {
  return `${text.replace(QWEN_MARKER, ' ')}${QWEN_END}`;
}

/** Only the search evals use it, to compare with EmbeddingGemma 2; the panel always searches with that one. */
export const QWEN_NOTES_PROFILE: EmbeddingProfile = {
  model: 'Qwen3-Embedding-0.6B',
  // 1 had no end token, and padded the shorter text of each pair on the wrong side.
  embedding: 2,
  storagePrefix: 'rag/',
  query: (question, savedEmbedding) =>
    savedEmbedding === FIRST_EMBEDDING
      ? `Instruct: ${NATIVE_RAG_QUERY_INSTRUCTION}\nQuery: ${question}`
      : withQwenEnd(`Instruct: ${NATIVE_RAG_QUERY_INSTRUCTION}\nQuery:${question}`),
  document: withQwenEnd,
  minScore: RAG_MIN_SCORE,
  matchesExactWords: true,
};

/**
 * EmbeddingGemma 2 scores everything higher than Qwen3. Measured 2026-12-24 like RAG_MIN_SCORE: 0.69 finds 90 % of
 * the wanted notes, and 36 % of off-topic messages get notes; 0.72 finds 81 %, with 19 %. For requested
 * searches nothing is lost up to 0.66.
 */
export const GEMMA_NOTES_PROFILE: EmbeddingProfile = {
  model: 'EmbeddingGemma-2',
  embedding: FIRST_EMBEDDING,
  storagePrefix: 'rag-gemma-2/',
  query: gemmaQuery,
  document: (text) => `title: none | text: ${text}`,
  minScore: { automatic: 0.69, requested: 0.69 },
  matchesExactWords: true,
};

/**
 * Answers of the AI in past chats have an index of their own, so they can't push notes out. `search_blocks` finds
 * them by exact words.
 */
export const GEMMA_CHAT_ANSWERS_PROFILE: EmbeddingProfile = {
  ...GEMMA_NOTES_PROFILE,
  storagePrefix: 'rag-chats/',
  matchesExactWords: false,
};

/**
 * Measured 2026-12-22 on 26 pictures read with 140 tokens (not yet repeated with 280): the right photo scored 0.67-0.82, a dense screenshot 0.59-0.76, and
 * unrelated pictures up to 0.66. The model name includes how finely a picture is read.
 */
export const GEMMA_PICTURES_PROFILE: EmbeddingProfile = {
  model: `EmbeddingGemma-2 pictures ${PICTURE_TOKENS}`,
  embedding: FIRST_EMBEDDING,
  storagePrefix: 'rag-pictures/',
  query: gemmaQuery,
  document: (path) => path,
  minScore: { automatic: 0.67, requested: 0.6 },
  matchesExactWords: false,
};

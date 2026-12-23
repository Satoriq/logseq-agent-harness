import { PICTURE_TOKENS } from '../gpu/search-models.ts';
import { NATIVE_RAG_QUERY_INSTRUCTION, RAG_MIN_SCORE } from './native-rag-constants.ts';
import type { RagSearchPurpose } from './native-rag-constants.ts';

/**
 * How one index talks to its embedding model. Vectors of different models can't be compared, so each
 * index has its own folder: changing the search mode never overwrites the index of another mode.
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
  minScore: Readonly<Record<RagSearchPurpose, number>>;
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
 * EmbeddingGemma 2 scores everything higher than Qwen3. Measured 2026-12-22 on 12 notes and 20 questions
 * (English and Ukrainian): the right note scored 0.71 or more, unrelated notes up to 0.68.
 */
export const GEMMA_NOTES_PROFILE: EmbeddingProfile = {
  model: 'EmbeddingGemma-2',
  embedding: FIRST_EMBEDDING,
  storagePrefix: 'rag-gemma-2/',
  query: gemmaQuery,
  document: (text) => `title: none | text: ${text}`,
  minScore: { automatic: 0.69, requested: 0.62 },
  matchesExactWords: true,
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

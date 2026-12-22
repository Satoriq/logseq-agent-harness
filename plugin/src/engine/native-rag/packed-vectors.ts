import { float16Lookup } from './vector-codec.ts';

/**
 * One page's vectors in two forms, each in a single buffer: the full float16
 * values, and a quick form that says which vectors are worth an exact score.
 * Both note-search models are trained so that the first part of a vector works
 * as a smaller vector of its own.
 */
export type PackedVectors = { dims: number; values: Uint16Array; quick: Int8Array };

const QUICK_DIMS = 256;
/** Measured on 70,000 crowded vectors: the best match was always among these, and 99.6% of the best 24. */
export const MAX_EXACT_SCORES = 8_000;
/** Spreads the values of a unit vector over a byte; a rare larger one is cut off. */
const QUICK_SCALE = 400;
const QUICK_LIMIT = 127;
/** Keeps the sum of all products inside a 32-bit integer. */
const QUICK_QUERY_SCALE = 32_767;

const quickDims = (dims: number): number => Math.min(QUICK_DIMS, dims);

function quickNorm(value: (index: number) => number, dims: number): number {
  let squares = 0;
  for (let index = 0; index < dims; index += 1) squares += value(index) ** 2;
  return Math.sqrt(squares) || 1;
}

/** Copies vectors of one size next to each other. */
export function packVectors(vectors: readonly Uint16Array[]): PackedVectors {
  const dims = vectors[0]?.length ?? 0;
  const short = quickDims(dims);
  const table = float16Lookup();
  const values = new Uint16Array(vectors.length * dims);
  const quick = new Int8Array(vectors.length * short);

  for (const [position, vector] of vectors.entries()) {
    if (vector.length !== dims) throw new Error('Native RAG vectors of one page must have the same size.');

    values.set(vector, position * dims);
    const valueAt = (index: number): number => table[vector[index] ?? 0] ?? 0;
    const norm = quickNorm(valueAt, short);

    for (let index = 0; index < short; index += 1) {
      const scaled = Math.round((valueAt(index) / norm) * QUICK_SCALE);
      quick[position * short + index] = Math.max(-QUICK_LIMIT, Math.min(QUICK_LIMIT, scaled));
    }
  }

  return { dims, values, quick };
}

/** One full vector, without copying it. */
export function vectorAt({ dims, values }: PackedVectors, position: number): Uint16Array {
  return values.subarray(position * dims, (position + 1) * dims);
}

/** The question in the quick form's units. */
export function quickQuery(query: Float32Array): Int32Array {
  const short = quickDims(query.length);
  const norm = quickNorm((index) => query[index] ?? 0, short);
  return Int32Array.from(query.subarray(0, short), (value) => Math.round((value / norm) * QUICK_QUERY_SCALE));
}

/** A rough score, only good for comparing with other rough scores. */
export function quickScore({ quick }: PackedVectors, position: number, query: Int32Array): number {
  const start = position * query.length;
  let score = 0;

  // Search runs this for every stored value; the page's size was checked, so the casts can't fail.
  for (let index = 0; index < query.length; index += 1) {
    score = (score + Math.imul(quick[start + index] as number, query[index] as number)) | 0;
  }

  return score;
}

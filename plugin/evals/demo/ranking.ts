import { wordQuery } from '../../../core/src/tools/word-search.ts';

const K1 = 1.2;
const B = 0.75;
const HALF = 0.5;
const TOKEN = /[\p{L}\p{N}]+(?:[.,/'’_-][\p{L}\p{N}]+)*/gu;
export const DEPTH = 20;

function ranked(scores: Map<string, number>, depth = DEPTH) {
  return [...scores]
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
    .slice(0, depth)
    .map(([id]) => id);
}

// Tokenize separately to retain term frequency and avoid the query length cap on documents.
function terms(text: string) {
  return (text.match(TOKEN) ?? []).flatMap((token) => wordQuery(token).words.map(({ stem }) => stem));
}

export function bm25(documents: Map<string, string>) {
  const postings = new Map<string, Map<string, number>>();
  const lengths = new Map<string, number>();
  let total = 0;

  for (const [id, text] of documents) {
    const words = terms(text);
    lengths.set(id, words.length);
    total += words.length;

    for (const word of words) {
      const counts = postings.get(word) ?? new Map<string, number>();
      counts.set(id, (counts.get(id) ?? 0) + 1);
      postings.set(word, counts);
    }
  }

  const average = total / documents.size;

  return (query: string) => {
    const scores = new Map<string, number>();

    for (const word of new Set(terms(query))) {
      const counts = postings.get(word);
      if (!counts) continue;

      const idf = Math.log1p((documents.size - counts.size + HALF) / (counts.size + HALF));

      for (const [id, tf] of counts) {
        const length = (lengths.get(id) ?? 0) / average;
        const weight = (idf * tf * (K1 + 1)) / (tf + K1 * (1 - B + B * length));
        scores.set(id, (scores.get(id) ?? 0) + weight);
      }
    }

    return ranked(scores);
  };
}

export function fuse(lists: readonly string[][], k: number) {
  const scores = new Map<string, number>();

  for (const list of lists) {
    for (const [index, id] of [...new Set(list)].entries()) {
      scores.set(id, (scores.get(id) ?? 0) + 1 / (k + index + 1));
    }
  }

  return ranked(scores);
}

export function normalize(vector: number[]) {
  const norm = Math.hypot(...vector);
  if (!Number.isFinite(norm) || !norm) throw new Error('Invalid embedding');

  return vector.map((value) => value / norm);
}

export function similarities(documents: Map<string, number[]>, query: number[], depth = DEPTH) {
  const scores = new Map<string, number>();

  for (const [id, vector] of documents) {
    if (vector.length !== query.length) throw new Error('Mismatched embedding dimensions');

    let similarity = 0;
    for (let index = 0; index < vector.length; index++) similarity += (vector[index] ?? 0) * (query[index] ?? 0);
    scores.set(id, similarity);
  }

  return ranked(scores, depth).map((uuid) => ({ uuid, score: scores.get(uuid) ?? 0 }));
}

export function nearest(documents: Map<string, number[]>, query: number[]) {
  return similarities(documents, query).map((hit) => hit.uuid);
}

import type { RagChunk } from '../../../../core/src/rag/rag-chunker.ts';
import { FIRST_EMBEDDING } from './embedding-profiles.ts';

const STORED_HASH_CHARS = 24;
const SEPARATOR = ':';

/** Names a text and how it was embedded, so a vector made in an older way is not reused. */
export function fragmentHash(chunk: RagChunk, embedding: number): string {
  const hash = chunk.sourceHash.slice(0, STORED_HASH_CHARS);
  return embedding === FIRST_EMBEDDING ? hash : `${embedding}${SEPARATOR}${hash}`;
}

/** How the vector saved with this hash was made. */
export function embeddingOf(hash: string): number {
  const end = hash.indexOf(SEPARATOR);
  return end < 0 ? FIRST_EMBEDDING : Number(hash.slice(0, end));
}

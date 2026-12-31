import { PIECE_SIZES } from './piece-constants.ts';
import type { RagChunk } from '../../../../core/src/rag/rag-chunker.ts';
import { cutIntoSentencePieces } from './sentence-pieces.ts';
import { sha256Hex } from './text-hash.ts';

export { PIECE_SIZES };

export type PieceSize = (typeof PIECE_SIZES)[number];
export const DEFAULT_PIECE_SIZE = 200;

/** Goes up when notes are cut in a new way. Far below the gap between two sizes, so their sum is always unique. */
const PIECE_FORMAT = 1;

/** Which way of cutting, and which size, a saved page's pieces were made with. */
export function pieceStamp(size: PieceSize): number {
  return size + PIECE_FORMAT;
}

export function readPieceSize(value: unknown): PieceSize {
  return PIECE_SIZES.find((size) => size === value || String(size) === value) ?? DEFAULT_PIECE_SIZE;
}

/**
 * Keep the full fragment and its ordinal. Even a match on a few words opens the surrounding text.
 * Text that fits into one piece gets none: the full fragment already says the same.
 */
export function withNotePieces(chunks: readonly RagChunk[], size: PieceSize): RagChunk[] {
  return chunks.flatMap((chunk) => {
    const pieces = new Set(cutIntoSentencePieces(chunk.ownText, size));
    if (pieces.size < 2) return [chunk];

    return [
      chunk,
      ...Array.from(pieces, (text) => ({
        ...chunk,
        text,
        sourceHash: sha256Hex(`piece-v2\n${chunk.sourceUuid}\n${chunk.ordinal}\n${text}`),
      })),
    ];
  });
}

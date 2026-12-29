import { splitBody, type RagChunk } from '../../../../core/src/rag/rag-chunker.ts';
import { sha256Hex } from './text-hash.ts';

export const PIECE_SIZES = [600, 400, 280, 200, 140] as const;
export type PieceSize = (typeof PIECE_SIZES)[number];
export const DEFAULT_PIECE_SIZE = 200;

export function readPieceSize(value: unknown): PieceSize {
  return PIECE_SIZES.find((size) => size === value || String(size) === value) ?? DEFAULT_PIECE_SIZE;
}

/** Keep the full fragment and its ordinal. Even a match on a few words opens the surrounding text. */
export function withNotePieces(chunks: readonly RagChunk[], size: PieceSize): RagChunk[] {
  return chunks.flatMap((chunk) => {
    if (!chunk.longBody) return [chunk];
    const pieces = new Set(splitBody(chunk.longBody, size, Math.floor(size / 5)));
    return [
      chunk,
      ...Array.from(pieces, (text) => ({
        ...chunk,
        text,
        sourceHash: sha256Hex(`piece-v1\n${chunk.sourceUuid}\n${chunk.ordinal}\n${text}`),
      })),
    ];
  });
}

/**
 * How finely long notes are cut for search (engine/native-rag/note-pieces.ts). The choice has a table of its own in
 * the note-search card, because Logseq's own settings form can only show a plain list.
 */

/** Characters in one piece; 0 adds no pieces. */
export const NOTE_PIECE_SIZES = [0, 600, 400, 280, 200, 140] as const;

export type NotePieceSize = (typeof NOTE_PIECE_SIZES)[number];

export const DEFAULT_NOTE_PIECE_SIZE: NotePieceSize = 200;

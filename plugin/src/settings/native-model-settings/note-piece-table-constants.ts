import type { NotePieceSize } from '../plugin-settings-schema/note-piece-settings-constants.ts';

export const NOTE_PIECE_CLASS = {
  root: 'lsai-note-pieces',
  table: 'lsai-note-pieces-table',
  scroll: 'lsai-note-pieces-scroll',
  hint: 'lsai-native-model-about',
  title: 'lsai-privacy-label',
  choice: 'lsai-note-pieces-choice',
  selected: 'is-selected',
} as const;

export const NOTE_PIECE_RADIO_NAME = 'note-piece-size';

/** Percent of the questions, and how much longer a whole index takes. */
type Measured = { addedTime: number; longFirst: number; otherFirst: number };

/**
 * Measured 2026-12-24 with EmbeddingGemma 2 on invented English notes: 88 questions about one part of a long note, 255
 * other ones, and the time to embed 980 fragments (44 s without pieces) on a MacBook Air M2.
 */
export const NOTE_PIECE_MEASURED: Readonly<Record<NotePieceSize, Measured>> = {
  0: { addedTime: 0, longFirst: 52, otherFirst: 82 },
  600: { addedTime: 11, longFirst: 53, otherFirst: 82 },
  400: { addedTime: 12, longFirst: 60, otherFirst: 82 },
  280: { addedTime: 13, longFirst: 66, otherFirst: 82 },
  200: { addedTime: 16, longFirst: 73, otherFirst: 82 },
  140: { addedTime: 22, longFirst: 76, otherFirst: 81 },
};

const MINUS = '−';

function signed(points: number): string {
  if (points === 0) return '';

  return ` (${points > 0 ? '+' : MINUS}${Math.abs(points)})`;
}

export const NOTE_PIECE_TEXT = {
  title: 'Small pieces for long notes',
  about:
    'One long note gets one vector, and a single sentence in it is then hard to find. With pieces, every few sentences get a vector of their own, and search still shows the whole note. After a change, build the index once more: only the pieces are new, everything else is kept.',
  columns: ['Piece size', 'Indexing time', 'Right note first: long notes', 'Right note first: other notes'],
  size: (size: NotePieceSize): string => (size === 0 ? 'Off' : `${size} characters`),
  recommended: ' (recommended)',
  time: (percent: number): string => (percent === 0 ? 'no extra time' : `about +${percent}%`),
  score: (percent: number, without: number): string => `${percent}%${signed(percent - without)}`,
  measured:
    'Measured with EmbeddingGemma 2 on 343 test questions. In brackets: percentage points more or fewer than Off. Your notes can differ: the more long notes you have, the more time it adds.',
} as const;

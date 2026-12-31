import { readFiniteNumber } from '../../../../core/src/shared/field-readers.ts';
import { DEFAULT_NOTE_PIECE_SIZE, NOTE_PIECE_SIZES } from './note-piece-settings-constants.ts';
import type { NotePieceSize } from './note-piece-settings-constants.ts';

/** The saved piece size, or the recommended one when nothing usable is saved. */
export function notePieceSizeForSetting(saved: unknown): NotePieceSize {
  const size = readFiniteNumber(saved);
  return NOTE_PIECE_SIZES.find((choice) => choice === size) ?? DEFAULT_NOTE_PIECE_SIZE;
}

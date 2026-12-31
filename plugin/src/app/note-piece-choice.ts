import type { NotePieceOptions } from '../settings/native-model-settings/note-piece-table.ts';
import { notePieceSizeForSetting } from '../settings/plugin-settings-schema/note-piece-settings.ts';
import type { NotePieceSize } from '../settings/plugin-settings-schema/note-piece-settings-constants.ts';
import { currentSettings } from './logseq-host.ts';

export function currentNotePieceSize(): NotePieceSize {
  return notePieceSizeForSetting(currentSettings().notePieceSize);
}

/** What the table in the note-search card shows and saves. */
export const NOTE_PIECE_CHOICE: NotePieceOptions = {
  current: currentNotePieceSize,
  pick: (notePieceSize) => logseq.updateSettings({ notePieceSize }),
};

import type { NoteContext } from './note-sources.ts';

export const EMPTY_NOTE_CONTEXT: NoteContext = { text: '', sources: [], sentUuidsBySource: [], sentUuids: [] };

/** The caller cannot distinguish hidden matches from an empty result. */
export const NO_VISIBLE_NOTES = 'No matching notes in the index.';

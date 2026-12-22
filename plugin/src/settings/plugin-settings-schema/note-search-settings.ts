import type { SettingSchemaDesc } from '@logseq/libs/dist/LSPlugin';
import { NATIVE_RAG_EMBEDDING_MODEL } from '../../engine/gpu/native-models.ts';
import { PICTURE_EMBEDDING_MODEL } from '../../engine/gpu/search-models.ts';
import type { SearchModelId } from '../../engine/gpu/search-models.ts';
import { enumSetting } from './settings-sections.ts';
import { SETTING_TEXT } from './settings-text-constants.ts';

/** Which models note search uses. Memory was measured in the test instance (2026-12-22), with both loaded together. */

export const NOTE_SEARCH_MODE_KEY = 'noteSearchMode';

export type NoteSearchMode = {
  choice: string;
  /** The model that embeds notes and questions about them. */
  notesModel: SearchModelId;
  searchesPictures: boolean;
};

const NOTES_ONLY: NoteSearchMode = {
  choice: 'Notes only (Qwen3)',
  notesModel: NATIVE_RAG_EMBEDDING_MODEL.id,
  searchesPictures: false,
};

/** The first is the default: a new version must not download a model nobody asked for. */
export const NOTE_SEARCH_MODES: readonly NoteSearchMode[] = [
  NOTES_ONLY,
  {
    choice: 'Notes and pictures, best (Qwen3 + EmbeddingGemma 2)',
    notesModel: NATIVE_RAG_EMBEDDING_MODEL.id,
    searchesPictures: true,
  },
  {
    choice: 'Notes and pictures, light (EmbeddingGemma 2)',
    notesModel: PICTURE_EMBEDDING_MODEL.id,
    searchesPictures: true,
  },
];

export function noteSearchModeForSetting(choice: string | undefined): NoteSearchMode {
  return NOTE_SEARCH_MODES.find((mode) => mode.choice === choice) ?? NOTES_ONLY;
}

export function noteSearchModeSetting(): SettingSchemaDesc {
  return enumSetting(
    NOTE_SEARCH_MODE_KEY,
    SETTING_TEXT.noteSearchMode,
    NOTE_SEARCH_MODES.map((mode) => mode.choice),
  );
}

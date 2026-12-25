import type { DefaultModel } from './default-model.ts';
import type { ImportKind } from '../import/import-types.ts';

/** A file that the user picked in the panel. A PDF comes as base64, any other file as its text. */
export type PickedImport = {
  name: string;
  kind: ImportKind;
  text?: string;
  data?: string;
};

/** What importing one file would do or did. `sample` is the start of the text that goes in. */
export type ImportResult = {
  name: string;
  title: string;
  /** The page it goes to. */
  page: string;
  uuid: string | null;
  added: number;
  removed: number;
  state: 'new' | 'changed' | 'same' | 'failed';
  sample: string;
  /** Why it can't be imported. */
  error?: string;
};

export const MAX_IMPORT_FILES = 50;
export const IMPORT_FILE_TYPES = '.vtt,.srt,.txt,.md,.markdown,.pdf';

export const MEETING_PROMPT_LIMIT = 8000;
export type MeetingRequest = {
  uuid: string;
  prompt: string;
  choice: DefaultModel;
  saveChat: boolean;
};

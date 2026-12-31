import type { SettingSchemaDesc } from '@logseq/libs/dist/LSPlugin';
import { DEFAULT_FOUND_PICTURES } from '../../../../core/src/contracts/found-notes.ts';
import { displayText } from '../../../../core/src/shared/text-format.ts';
import type { SettingText } from './settings-text-constants.ts';

const PICTURE_LIMIT_KEY = 'maxFoundPictures';

const PICTURE_LIMIT_TEXT: SettingText = [
  'Most pictures per search',
  `How many matching pictures from your notes one search may add, besides the notes. 0 leaves pictures out. There is no maximum: only pictures that match well enough are added. The default is ${DEFAULT_FOUND_PICTURES}. New Orchestrator chats start with this number, up to 200, and each chat can change its own with the Search button.`,
];

/** Logseq saves a number field as a number, and an emptied one as text or null. */
export type PictureLimitSettings = { [PICTURE_LIMIT_KEY]?: number | string | null };

/** Null for a blank or unusable number. */
function pictureLimit(typed: unknown): number | null {
  const text = displayText(typed).trim();
  const limit = Number(text);
  return text !== '' && Number.isSafeInteger(limit) && limit >= 0 ? limit : null;
}

export function maxPicturesForSettings(settings: PictureLimitSettings): number {
  return pictureLimit(settings[PICTURE_LIMIT_KEY]) ?? DEFAULT_FOUND_PICTURES;
}

/** What to tell the user about a number that can't be used; the default counts instead. */
export function pictureLimitProblem(changed: PictureLimitSettings): string | null {
  const typed = displayText(changed[PICTURE_LIMIT_KEY]).trim();
  if (typed === '' || pictureLimit(typed) !== null) return null;

  return `"${typed}" is not a number of pictures. Use 0 or a larger whole number. Until then, ${DEFAULT_FOUND_PICTURES} counts.`;
}

export function pictureLimitSetting(): SettingSchemaDesc {
  const [title, description] = PICTURE_LIMIT_TEXT;
  return { key: PICTURE_LIMIT_KEY, type: 'number', default: DEFAULT_FOUND_PICTURES, title, description };
}

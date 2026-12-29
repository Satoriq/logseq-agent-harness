import type { NativeRagContext, NativeRagResult } from './index.ts';
import { NO_NOTES_FOUND } from './native-rag-constants.ts';

/** The best notes stay first; the best pictures follow them, before the weaker notes a small prompt leaves out. */
const NOTES_BEFORE_PICTURES = 2;
/** The other pictures come after all notes, so that many pictures never take the room of a note. */
const PICTURES_BEFORE_OTHER_NOTES = 2;
const PICTURE_LABEL = 'Picture: ';
const pictureNote = (uuid: string): string =>
  'This block is a picture that matches the question. What it shows is not described here. ' +
  `To show it to the user, write ![short description](${uuid}) on its own line.`;

export function toRefs(results: readonly NativeRagResult[]): { uuid: string; ordinal: number }[] {
  return results.map(({ uuid, ordinal }) => ({ uuid, ordinal }));
}

export function toContext(results: readonly NativeRagResult[]): NativeRagContext {
  if (results.length === 0) return NO_NOTES_FOUND;

  return {
    text: `Retrieved Logseq context (answer from this only when relevant):\n${results.map(({ label, text }) => `[${label}]\n${text}`).join('\n\n')}`,
    sources: results.map(({ uuid, label }) => ({ uuid, label })),
    passages: results.map(({ uuid, label, text }) => ({ uuid, label, text })),
  };
}

/** Scores of the two indexes can't be compared, so pictures get a fixed place among the notes. */
export function withPictures(
  notes: readonly NativeRagResult[],
  pictures: readonly NativeRagResult[],
): NativeRagResult[] {
  const shown = new Set(pictures.map(({ uuid }) => uuid));
  const others = notes.filter(({ uuid }) => !shown.has(uuid));
  const marked = pictures.map((picture) => ({
    ...picture,
    label: `${PICTURE_LABEL}${picture.label}`,
    text: `${picture.text}\n${pictureNote(picture.uuid)}`,
  }));
  return [
    ...others.slice(0, NOTES_BEFORE_PICTURES),
    ...marked.slice(0, PICTURES_BEFORE_OTHER_NOTES),
    ...others.slice(NOTES_BEFORE_PICTURES),
    ...marked.slice(PICTURES_BEFORE_OTHER_NOTES),
  ];
}

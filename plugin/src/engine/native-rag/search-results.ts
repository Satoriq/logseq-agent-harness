import type { NativeRagContext, NativeRagResult } from './index.ts';
import { NO_NOTES_FOUND } from './native-rag-constants.ts';

/** The best notes stay first; pictures follow them, before the weaker notes a small prompt leaves out. */
const NOTES_BEFORE_PICTURES = 2;
const PICTURE_LABEL = 'Picture: ';
const PICTURE_NOTE = 'This block is a picture that matches the question. What it shows is not described here.';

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
    text: `${picture.text}\n${PICTURE_NOTE}`,
  }));
  return [...others.slice(0, NOTES_BEFORE_PICTURES), ...marked, ...others.slice(NOTES_BEFORE_PICTURES)];
}

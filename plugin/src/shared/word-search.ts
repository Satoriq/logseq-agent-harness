import { WHITESPACE_RUN } from '../../../core/src/shared/text-patterns.ts';

/** True when `text` has every word of `search`, in any order. An empty search finds everything. */
export function hasEveryWord(text: string, search: string): boolean {
  const lowerText = text.toLowerCase();
  return search
    .toLowerCase()
    .split(WHITESPACE_RUN)
    .every((word) => lowerText.includes(word));
}

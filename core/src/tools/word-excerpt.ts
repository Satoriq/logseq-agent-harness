import { scoreOfText } from './word-search.ts';
import type { WordQuery } from './word-search.ts';

/** How far apart the parts start that are compared. */
const STEP_CHARS = 40;
/** The rest of a word, a link or an id that was cut in two. Only a short one, because Chinese text has no spaces. */
const CUT_AT_START = /^\S{0,60}\s+/u;
const CUT_AT_END = /\s+\S{0,60}$/u;
const ELLIPSIS = '…';

/** Where the best part starts. Of several that fit as well, the one in the middle has text on both sides of the words. */
function bestStart(starts: readonly number[], scores: readonly number[]): number {
  const best = Math.max(...scores);
  const first = scores.indexOf(best);
  if (first === 0) return 0;

  const worse = scores.findIndex((score, index) => index > first && score < best);
  const last = worse === -1 ? scores.length - 1 : worse - 1;
  return starts[Math.floor((first + last) / 2)] ?? 0;
}

/** The part of a long text, about `length` characters, that fits a search best. `text` is what the reader may see. */
export function excerptAround(text: string, query: WordQuery, length: number): string {
  const lastStart = text.length - length;
  if (lastStart <= 0) return text;

  const count = Math.ceil(lastStart / STEP_CHARS) + 1;
  const starts = Array.from({ length: count }, (_, index) => Math.min(index * STEP_CHARS, lastStart));
  const scores = starts.map((start) => scoreOfText(query, text.slice(start, start + length)).total);
  const start = bestStart(starts, scores);
  const part = text.slice(start, start + length);
  const fromWord = start === 0 ? part : `${ELLIPSIS}${part.replace(CUT_AT_START, '')}`;
  return start === lastStart ? fromWord : `${fromWord.replace(CUT_AT_END, '')}${ELLIPSIS}`;
}

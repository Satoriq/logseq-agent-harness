import { LINE_BREAK } from '../../../core/src/shared/text-patterns.ts';
/** Compatibility exports while browser-safe proposed-write text grammar moves into core. */
export {
  formatTag,
  linkedPageTitles,
  MAX_OUTLINE_CHARACTERS,
  mentionsTag,
  normalizeOutline,
  quoteText,
  tagsEdn,
  tagsIn,
  webLinkWarnings,
} from '../../../core/src/tools/graph-write-text.ts';

/** What a line of words may not start with: it would become another kind of block. */
const OUTLINE_MARK = /^(?:[-*+]\s+|#{1,6}\s+)+/u;

/** One line of words. A line break or a list mark would start a block of its own. */
export function oneLine(text: string): string {
  return text.split(LINE_BREAK).join(' ').trim().replace(OUTLINE_MARK, '');
}

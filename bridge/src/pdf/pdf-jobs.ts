import type { ToolOutput } from '../tools/tool-contracts/index.ts';

/** Reads every page's text, for the banned-words check. Not offered to models as a tool. */
export const WHOLE_TEXT_JOB = 'pdf_text';

/** `unreadPages`: pages that show something but have no text to check, such as scans. Counted from 1. */
export type PdfOutput = ToolOutput & {
  /** How many pages were read before the size limit; missing when all were. */
  resultLimit?: number;
  unreadPages?: number[];
};

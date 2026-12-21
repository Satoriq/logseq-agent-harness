import { createHash } from 'node:crypto';
import { WHOLE_TEXT_JOB } from './pdf-jobs.ts';
import { processPdf } from './pdf-tools.ts';

/** A chat sends its PDFs again with each message, so the last few are not parsed every time. */
const MAX_KEPT_TEXTS = 4;

export type PdfText = {
  text: string;
  /** False when the document was too long to read to its end. */
  complete: boolean;
};

/** The text of attached PDFs, for the banned-words check. Kept in memory only. */
export class PdfTexts {
  readonly #recent = new Map<string, Promise<PdfText>>();

  /** Rejects when the file can't be read, for example because it is locked. */
  read(data: string, signal: AbortSignal): Promise<PdfText> {
    const key = createHash('sha256').update(data).digest('hex');
    const known = this.#recent.get(key);
    if (known) return known;

    const text = readWholeText(data, signal);
    this.#recent.set(key, text);
    text.catch(() => this.#recent.delete(key));
    if (this.#recent.size > MAX_KEPT_TEXTS) this.#recent.delete(this.#recent.keys().next().value as string);

    return text;
  }
}

async function readWholeText(data: string, signal: AbortSignal): Promise<PdfText> {
  const { text, resultLimit } = await processPdf({ name: WHOLE_TEXT_JOB, data, page: 1, query: '', offset: 0 }, signal);
  return { text, complete: resultLimit === undefined };
}

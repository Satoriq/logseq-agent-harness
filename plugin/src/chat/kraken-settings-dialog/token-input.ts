import { readWorkLimits } from '../../../../core/src/contracts/work-limits.ts';
import { WHITESPACE_RUN } from '../../../../core/src/shared/text-patterns.ts';
import { listen } from '../../shared/dom/events.ts';
import { settingsInput } from '../settings-field.ts';
import { MAX_REPORT_TOKENS_CHARACTERS } from './kraken-settings-dialog-constants.ts';

const DIGITS_ONLY = /^\d+$/u;
const DIGIT = /\d/gu;
/** "100,000", as English text writes it. "1,5" is not one, so it stays a mistake instead of turning into 15. */
const COMMA_GROUPS = /^\d{1,3}(?:,\d{3})+$/u;
/** Every place with a multiple of three digits after it. */
const BETWEEN_THOUSANDS = /\B(?=(?:\d{3})+$)/gu;

function withoutSeparators(value: string): string {
  const text = value.replace(WHITESPACE_RUN, '');
  return COMMA_GROUPS.test(text) ? text.replaceAll(',', '') : text;
}

/** "100000" → "100 000". Anything that is not a whole number stays as it was typed. */
export function groupThousands(value: string): string {
  const text = withoutSeparators(value);
  return DIGITS_ONLY.test(text) ? text.replace(BETWEEN_THOUSANDS, ' ') : value;
}

/** The number in the box, or null when it is not one that the Bridge accepts. */
export function readReportTokens(value: string): number | null {
  try {
    return readWorkLimits({ krakenReportTokens: withoutSeparators(value) }).krakenReportTokens;
  } catch {
    // What is wrong with it is said beside the box.
    return null;
  }
}

/** Where the cursor belongs in the grouped text: behind as many digits as before. */
export function caretAfterDigits(text: string, digitCount: number): number {
  if (digitCount === 0) return 0;

  const lastDigit = [...text.matchAll(DIGIT)][digitCount - 1];
  return lastDigit ? lastDigit.index + 1 : text.length;
}

function regroup(input: HTMLInputElement): void {
  const box = input;
  const grouped = groupThousands(box.value);
  if (grouped === box.value) return;

  const digitsBefore = box.value.slice(0, box.selectionStart ?? box.value.length).match(DIGIT)?.length ?? 0;
  box.value = grouped;
  const caret = caretAfterDigits(grouped, digitsBefore);
  box.setSelectionRange(caret, caret);
}

type TokenInputOptions = { label: string; tokens: number; signal: AbortSignal };

/** A box for a number of tokens that keeps its thousands apart while you type. A number box can't show them. */
export function createTokenInput(doc: Document, { label, tokens, signal }: TokenInputOptions): HTMLInputElement {
  const input = settingsInput(doc, { label, maxLength: MAX_REPORT_TOKENS_CHARACTERS, type: 'text' });
  input.inputMode = 'numeric';
  input.value = groupThousands(String(tokens));
  listen({ target: input, type: 'input', listener: () => regroup(input), signal });
  return input;
}

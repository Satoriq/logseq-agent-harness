import { searchNumber } from '../../../../core/src/contracts/search-settings.ts';
import type { SearchNumberKey } from '../../../../core/src/contracts/search-settings.ts';
import { WHITESPACE_RUN } from '../../../../core/src/shared/text-patterns.ts';
import { listen } from '../../shared/dom/events.ts';
import { settingsInput } from '../settings-field.ts';
import {
  MAX_NUMBER_CHARACTERS,
  SEARCH_SETTINGS_CLASS,
  SEARCH_SETTINGS_TEXT,
} from './search-settings-dialog-constants.ts';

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

/** What an empty box means, for a setting that may have no number. It is kept as 0. */
const EMPTY_BOX_TEXT: Partial<Record<SearchNumberKey, string>> = {
  searches: SEARCH_SETTINGS_TEXT.noMinimum,
  wordSearches: SEARCH_SETTINGS_TEXT.noMinimum,
  webSearches: SEARCH_SETTINGS_TEXT.noMinimum,
  webPages: SEARCH_SETTINGS_TEXT.noMinimum,
  hybridWords: SEARCH_SETTINGS_TEXT.noLimit,
  hybridVectors: SEARCH_SETTINGS_TEXT.noLimit,
  reportTokens: SEARCH_SETTINGS_TEXT.noLimit,
};

/** The number in the box, or null when that setting can't have it. */
export function readTypedNumber(key: SearchNumberKey, value: string): number | null {
  const text = withoutSeparators(value);
  if (!text && EMPTY_BOX_TEXT[key] !== undefined) return 0;

  return DIGITS_ONLY.test(text) ? searchNumber(key, Number(text)) : null;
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

type NumberInputOptions = {
  key: SearchNumberKey;
  label: string;
  value: number;
  signal: AbortSignal;
  onNumber: (value: number) => void;
  /** What was left in the box can't be used, so the last usable number is shown again. */
  onRejected: () => void;
};

/** A box for a whole number that keeps its thousands apart while you type. A number box can't show them. */
export function createNumberInput(doc: Document, options: NumberInputOptions): HTMLInputElement {
  const { key, label, value, signal, onNumber, onRejected } = options;
  const input = settingsInput(doc, { label, maxLength: MAX_NUMBER_CHARACTERS, type: 'text' });
  input.className = SEARCH_SETTINGS_CLASS.number;
  input.inputMode = 'numeric';
  const emptyText = EMPTY_BOX_TEXT[key];
  input.placeholder = emptyText ?? '';
  let usable = value;
  const display = (): string => (emptyText !== undefined && usable === 0 ? '' : groupThousands(String(usable)));
  input.value = display();

  const handleInput = (): void => {
    regroup(input);
    const typed = readTypedNumber(key, input.value);
    if (typed === null || typed === usable) return;

    usable = typed;
    onNumber(typed);
  };

  const handleBlur = (): void => {
    const rejected = readTypedNumber(key, input.value) === null;
    input.value = display();
    if (rejected) onRejected();
  };

  listen({ target: input, type: 'input', listener: handleInput, signal });
  listen({ target: input, type: 'blur', listener: handleBlur, signal });
  return input;
}

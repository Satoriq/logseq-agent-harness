import { isRecord } from '../../../core/src/shared/guards.ts';
import { WHITESPACE_RUN } from '../../../core/src/shared/text-patterns.ts';
import { AnswerFormatError, jsonIn } from '../providers/background-questions.ts';
import type { ProposedFinding, StepAnswer } from './investigation-types.ts';

/** From one step. A model that lists every line as a finding has found nothing. */
const MAX_FINDINGS = 30;
const MAX_LISTED_TEXTS = 12;
const MAX_TEXT_CHARACTERS = 600;
const MAX_QUOTE_CHARACTERS = 500;
const MAX_ANSWER_CHARACTERS = 2_000;

function oneText(value: unknown, maximum: number): string | null {
  if (typeof value !== 'string') return null;

  const text = value.replace(WHITESPACE_RUN, ' ').trim();
  return text === '' || text.length > maximum ? null : text;
}

function wholeNumber(value: unknown): number | null {
  const number = typeof value === 'string' ? Number(value) : value;
  return typeof number === 'number' && Number.isSafeInteger(number) && number > 0 ? number : null;
}

function finding(value: unknown): ProposedFinding | null {
  if (!isRecord(value)) return null;

  const line = wholeNumber(value.line);
  const quote = oneText(value.quote, MAX_QUOTE_CHARACTERS);
  const text = oneText(value.text, MAX_TEXT_CHARACTERS);
  if (line === null || quote === null || text === null) return null;

  return { line, quote, text, hypothesis: wholeNumber(value.hypothesis), supports: value.supports !== false };
}

function texts(value: unknown, maximum: number): string[] {
  const list: unknown[] = Array.isArray(value) ? value : [value];
  return list.flatMap((item) => oneText(item, maximum) ?? []).slice(0, MAX_LISTED_TEXTS);
}

/** What a model gave, without the parts that don't have the right form. */
export function readAnswer(value: unknown): StepAnswer {
  if (!isRecord(value)) throw new AnswerFormatError('the answer is not a JSON object');

  const found: unknown[] = Array.isArray(value.findings) ? value.findings : [];
  return {
    findings: found.flatMap((item) => finding(item) ?? []).slice(0, MAX_FINDINGS),
    hypotheses: texts(value.hypotheses, MAX_TEXT_CHARACTERS),
    answer: texts(value.answer, MAX_ANSWER_CHARACTERS),
    nextSteps: texts(value.next_steps, MAX_TEXT_CHARACTERS),
  };
}

export function parseReply(reply: string): StepAnswer {
  return readAnswer(jsonIn(reply));
}

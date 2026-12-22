import type { EvalBlock } from './eval-notes.ts';
import type { AnswerNote, EvalAnswer, EvalQuestion } from './eval-questions.ts';
import type { EvalLanguage } from './evals-constants.ts';

const MARKUP = /\[\[|\]\]|[#`]/gu;
const WHITESPACE = /\s+/gu;

/** Standard deviations that hold 95 % of a normal distribution. */
const CONFIDENCE_Z = 1.96;

export type FoundNote = { uuid: string; text: string };

export type QuestionScore = {
  id: string;
  language: EvalLanguage;
  kind: string;
  /** Place of the first note with an answer, counted from 1; null when none was found. */
  firstRank: number | null;
  answersFound: number;
  answersWanted: number;
  /** Notes found that are neither an answer nor related. */
  others: number;
  missing: EvalAnswer[];
  leaked: EvalBlock[];
};

export type ScoreSummary = {
  questions: number;
  /** Share of questions whose first note has an answer. */
  firstRight: number;
  /** Share of the wanted notes that were found. */
  found: number;
  /** Mean of 1 / place of the first answer. */
  reciprocalRank: number;
  /** Mean number of notes per question that are neither an answer nor related. */
  others: number;
};

function plainText(text: string): string {
  return text.replace(MARKUP, '').replace(WHITESPACE, ' ').trim().toLowerCase();
}

/** A parent is found together with its children's text, and then the model gets to read the answer too. */
export function carries(note: FoundNote, block: EvalBlock): boolean {
  return note.uuid === block.uuid || plainText(note.text).includes(plainText(block.text));
}

/** The model reads only the part of a long note that was found, so that part has to hold the answer. */
function answers(note: FoundNote, { block, shows }: AnswerNote): boolean {
  return shows === null ? carries(note, block) : plainText(note.text).includes(plainText(shows));
}

export function scoreQuestion(question: EvalQuestion, notes: readonly FoundNote[]): QuestionScore {
  const { id, language, kind, related, hidden } = question;
  const isAnswer = (note: FoundNote, answer: EvalAnswer): boolean => answer.some((option) => answers(note, option));
  const firstIndex = notes.findIndex((note) => question.answers.some((answer) => isAnswer(note, answer)));
  const missing = question.answers.filter((answer) => !notes.some((note) => isAnswer(note, answer)));
  const expected = [...question.answers.flat().map(({ block }) => block), ...related];
  return {
    id,
    language,
    kind,
    firstRank: firstIndex === -1 ? null : firstIndex + 1,
    answersFound: question.answers.length - missing.length,
    answersWanted: question.answers.length,
    others: notes.filter((note) => !expected.some((block) => carries(note, block))).length,
    missing,
    leaked: hidden.filter((block) => notes.some((note) => carries(note, block))),
  };
}

function mean(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((total, value) => total + value, 0) / values.length;
}

export function summarize(scores: readonly QuestionScore[]): ScoreSummary {
  const answerable = scores.filter(({ answersWanted }) => answersWanted > 0);
  return {
    questions: scores.length,
    firstRight: mean(answerable.map(({ firstRank }) => (firstRank === 1 ? 1 : 0))),
    found: mean(answerable.map(({ answersFound, answersWanted }) => answersFound / answersWanted)),
    reciprocalRank: mean(answerable.map(({ firstRank }) => (firstRank === null ? 0 : 1 / firstRank))),
    others: mean(scores.map(({ others }) => others)),
  };
}

/**
 * Where the true share lies with 95 % confidence, when `share` was measured on `count` questions (Wilson score
 * interval): other questions of the same sort could have given any value in this range.
 */
export function likelyRange(share: number, count: number): { low: number; high: number } {
  if (count === 0) return { low: 0, high: 1 };

  const spread = CONFIDENCE_Z ** 2 / count;
  const center = (share + spread / 2) / (1 + spread);
  const deviation = Math.hypot(Math.sqrt((share * (1 - share)) / count), CONFIDENCE_Z / (2 * count));
  const reach = (CONFIDENCE_Z * deviation) / (1 + spread);
  return { low: Math.max(0, center - reach), high: Math.min(1, center + reach) };
}

/**
 * How often a change that does nothing would look at least this one-sided (two-sided sign test): 1 when as many
 * questions got better as worse, close to 0 when nearly all went one way.
 */
export function chanceOfLuck(better: number, worse: number): number {
  const count = better + worse;
  let ways = 1;
  let total = 0;

  for (let index = 0; index <= Math.min(better, worse); index += 1) {
    total += ways;
    ways = (ways * (count - index)) / (index + 1);
  }

  return Math.min(1, (2 * total) / 2 ** count);
}

/** What a baseline keeps of a question. */
export type SavedScore = Pick<QuestionScore, 'firstRank' | 'answersFound' | 'others'>;

/**
 * Above 0 when `now` is better than `before`, below 0 when it is worse. Only answers count: fewer other notes
 * must never hide a lost answer.
 */
export function compareAnswers(now: SavedScore, before: SavedScore): number {
  const rank = ({ firstRank }: SavedScore): number => firstRank ?? Number.MAX_SAFE_INTEGER;
  return Math.sign(now.answersFound - before.answersFound) || Math.sign(rank(before) - rank(now));
}

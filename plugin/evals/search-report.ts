import { EVAL_LANGUAGES, SCORE_DECIMALS } from './evals-constants.ts';
import type { EvalLanguage } from './evals-constants.ts';
import { chanceOfLuck, compareAnswers, likelyRange, summarize } from './search-scores.ts';
import type { FoundNote, QuestionScore, SavedScore, ScoreSummary } from './search-scores.ts';

const KIND_WIDTH = 16;
const NUMBER_WIDTH = 13;
const PERCENT = 100;
const SHOWN_TEXT_CHARS = 90;
const COLUMNS = ['questions', 'first right', 'likely range', 'found', 'MRR', 'other notes'];
const NO_VALUE = '-';

/** Below this, a change is taken as real: luck alone would show it less than once in 20 runs. */
const LUCK_LIMIT = 0.05;

export type QuestionReport = { score: QuestionScore; question: string; notes: readonly FoundNote[]; reasons: string[] };

const percent = (share: number): string => `${Math.round(share * PERCENT)} %`;

function tableRow(name: string, cells: readonly string[]): string {
  return name.padEnd(KIND_WIDTH) + cells.map((cell) => cell.padStart(NUMBER_WIDTH)).join('');
}

function qualityCells(scores: readonly QuestionScore[]): string[] {
  const answerable = scores.filter(({ answersWanted }) => answersWanted > 0).length;
  // Without answers to find, only the number of other notes says something.
  if (answerable === 0) return Array.from({ length: 4 }, () => NO_VALUE);

  const { firstRight, found, reciprocalRank } = summarize(scores);
  const { low, high } = likelyRange(firstRight, answerable);
  const range = `${Math.round(low * PERCENT)}-${percent(high)}`;
  return [percent(firstRight), range, percent(found), reciprocalRank.toFixed(SCORE_DECIMALS)];
}

function summaryRow(name: string, scores: readonly QuestionScore[]): string {
  const { questions, others } = summarize(scores);
  return tableRow(name, [String(questions), ...qualityCells(scores), others.toFixed(SCORE_DECIMALS)]);
}

function languageTable(language: EvalLanguage, scores: readonly QuestionScore[]): string {
  const kinds = [...new Set(scores.map(({ kind }) => kind))];
  const rows = kinds.map((name) =>
    summaryRow(
      name,
      scores.filter(({ kind }) => kind === name),
    ),
  );
  return [tableRow(language.toUpperCase(), COLUMNS), ...rows, summaryRow('all', scores)].join('\n');
}

type LanguageScores = { language: EvalLanguage; scores: QuestionScore[] };

/** Languages are never added up: a strong one would hide a weak one. */
function byLanguage(scores: readonly QuestionScore[]): LanguageScores[] {
  return EVAL_LANGUAGES.map((name) => ({
    language: name,
    scores: scores.filter(({ language }) => language === name),
  })).filter((group) => group.scores.length > 0);
}

export function formatTables(scores: readonly QuestionScore[]): string {
  return byLanguage(scores)
    .map((group) => languageTable(group.language, group.scores))
    .join('\n\n');
}

function shorten(text: string): string {
  const line = text.slice(text.lastIndexOf('Block: ')).split('\n')[0] ?? '';
  return line.length > SHOWN_TEXT_CHARS ? `${line.slice(0, SHOWN_TEXT_CHARS)}…` : line;
}

function isProblem({ missing, leaked, answersWanted, firstRank }: QuestionScore): boolean {
  return missing.length > 0 || leaked.length > 0 || (answersWanted > 0 && firstRank !== 1);
}

function describeProblem({ score, question, notes, reasons }: QuestionReport): string {
  const { id, leaked, firstRank } = score;
  return [
    `${id}: ${question}`,
    ...leaked.map((block) => `  LEAKED ${block.text}`),
    ...reasons.map((reason) => `  missed: ${reason}`),
    ...(firstRank !== null && firstRank > 1 ? [`  first answer in place ${firstRank}`] : []),
    `  first note: ${notes[0] ? shorten(notes[0].text) : 'nothing found'}`,
  ].join('\n');
}

/** The questions with a missing or late answer or a leak, and why each note was missed. One question alone shows all it found. */
export function formatProblems(reports: readonly QuestionReport[]): string {
  const [only, ...others] = reports;

  if (only && others.length === 0) {
    return [describeProblem(only), ...only.notes.map(({ text }, index) => `\n${index + 1}. ${text}`)].join('\n');
  }

  return reports
    .filter(({ score }) => isProblem(score))
    .map(describeProblem)
    .join('\n');
}

type LanguageBaseline = { summary: ScoreSummary; questions: Record<string, SavedScore> };
export type Baseline = Partial<Record<EvalLanguage, LanguageBaseline>>;

function languageBaseline(scores: readonly QuestionScore[]): LanguageBaseline {
  const summary = Object.fromEntries(
    Object.entries(summarize(scores)).map(([name, value]) => [name, Number(value.toFixed(SCORE_DECIMALS))]),
  ) as ScoreSummary;
  const questions = scores.map(({ id, firstRank, answersFound, others }) => [id, { firstRank, answersFound, others }]);
  return { summary, questions: Object.fromEntries(questions) as LanguageBaseline['questions'] };
}

export function toBaseline(scores: readonly QuestionScore[]): Baseline {
  return Object.fromEntries(byLanguage(scores).map((group) => [group.language, languageBaseline(group.scores)]));
}

function describeAnswers({ firstRank, answersFound }: SavedScore): string {
  return `${answersFound} found, first at ${firstRank ?? NO_VALUE}`;
}

function formatSummaryChange(now: ScoreSummary, before: ScoreSummary): string {
  return [
    `first right ${percent(before.firstRight)} -> ${percent(now.firstRight)}`,
    `found ${percent(before.found)} -> ${percent(now.found)}`,
    `other notes ${before.others.toFixed(SCORE_DECIMALS)} -> ${now.others.toFixed(SCORE_DECIMALS)}`,
  ].join(', ');
}

function describeLuck(better: number, worse: number): string {
  if (better + worse === 0) return '';

  return chanceOfLuck(better, worse) < LUCK_LIMIT ? ' Too one-sided to be luck.' : ' This can be luck.';
}

function languageChanges({ language, scores }: LanguageScores, { questions, summary }: LanguageBaseline): string {
  const changes = scores.flatMap((score) => {
    const before = questions[score.id];
    const change = before ? compareAnswers(score, before) : 0;
    return before && change !== 0 ? [{ score, before, isBetter: change > 0 }] : [];
  });
  const lines = changes.map(
    ({ score, before, isBetter }) =>
      `  ${isBetter ? 'better' : 'WORSE '} ${score.id}: ${describeAnswers(before)} -> ${describeAnswers(score)}`,
  );
  const better = changes.filter(({ isBetter }) => isBetter).length;
  const worse = changes.length - better;
  // The saved summary covers every question, so it says nothing about a part of them.
  const isWholeRun = scores.length === Object.keys(questions).length;
  return [
    `Against the baseline, ${language}: ${better} better, ${worse} worse.${describeLuck(better, worse)}`,
    ...(isWholeRun ? [`  ${formatSummaryChange(summarize(scores), summary)}`] : []),
    ...lines,
  ].join('\n');
}

export function formatChanges(scores: readonly QuestionScore[], baseline: Baseline): string {
  return byLanguage(scores)
    .flatMap((group) => {
      const before = baseline[group.language];
      return before ? [languageChanges(group, before)] : [];
    })
    .join('\n');
}

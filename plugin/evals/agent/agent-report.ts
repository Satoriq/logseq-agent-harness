import type { PlanUsage } from '../../../core/src/contracts/provider.ts';
import { MS_PER_SECOND } from '../../../core/src/shared/units.ts';
import { SCORE_DECIMALS } from '../evals-constants.ts';
import { likelyRange, chanceOfLuck } from '../search-scores.ts';
import { AGENT_MODES } from './agent-constants.ts';
import type { AgentMode } from './agent-constants.ts';
import { cameWithQuestion } from './agent-scores.ts';
import type { AgentQuestion } from './agent-questions.ts';
import type { AgentRun, AgentScore } from './agent-scores.ts';

const KIND_WIDTH = 16;
const CELL_WIDTH = 13;
const PERCENT = 100;
const LUCK_LIMIT = 0.05;
const MAX_SHOWN_ANSWER_CHARS = 160;
const NO_VALUE = '-';
/** A question counts as better or worse from this difference on. One fact of a long list is not enough. */
const CHANGED_SHARE = 0.25;

/** One answered question with its scores. */
export type AgentReport = { question: AgentQuestion; run: AgentRun; score: AgentScore };

/** The share of the facts in the answers, by mode and question. That is all a later run is compared with. */
export type AgentBaseline = Partial<Record<AgentMode, Record<string, number>>>;

const percent = (share: number): string => `${Math.round(share * PERCENT)} %`;

function tableRow(name: string, cells: readonly string[]): string {
  return name.padEnd(KIND_WIDTH) + cells.map((cell) => cell.padStart(CELL_WIDTH)).join('');
}

function mean(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((total, value) => total + value, 0) / values.length;
}

const ofMode = (reports: readonly AgentReport[], mode: AgentMode): AgentReport[] =>
  reports.filter(({ score }) => score.mode === mode);

function modesIn(reports: readonly AgentReport[]): AgentMode[] {
  return AGENT_MODES.filter((mode) => ofMode(reports, mode).length > 0);
}

function rightOf(reports: readonly AgentReport[]): string {
  return reports.length === 0
    ? NO_VALUE
    : `${reports.filter(({ score }) => score.isRight).length} of ${reports.length}`;
}

function factsOf(reports: readonly AgentReport[]): string {
  return reports.length === 0 ? NO_VALUE : percent(mean(reports.map(({ score }) => score.share)));
}

/** What the runs left of the plan. */
export function formatPlan({ window = NO_VALUE, used = 0, resetsAt }: PlanUsage): string {
  const reset = resetsAt === undefined ? '' : `, starts again ${new Date(resetsAt * MS_PER_SECOND).toLocaleString()}`;
  return `Claude plan: ${percent(used)} used (${window}${reset})`;
}

/** One line for each kind of question, one column for each mode. */
function kindTable(title: string, reports: readonly AgentReport[], cell: typeof rightOf): string {
  const modes = modesIn(reports);
  const kinds = [...new Set(reports.map(({ score }) => score.kind))];
  const row = (name: string, rows: readonly AgentReport[]): string =>
    tableRow(
      name,
      modes.map((mode) => cell(ofMode(rows, mode))),
    );
  return [
    tableRow(title, modes),
    ...kinds.map((kind) =>
      row(
        kind,
        reports.filter(({ score }) => score.kind === kind),
      ),
    ),
    row('all', reports),
  ].join('\n');
}

export function formatKinds(reports: readonly AgentReport[]): string {
  return `${kindTable('RIGHT ANSWERS', reports, rightOf)}\n\n${kindTable('FACTS FOUND', reports, factsOf)}`;
}

/** Of the questions whose answer is in the notes, how many had a link followed to it. */
function linkShare(reports: readonly AgentReport[]): string {
  const answerable = reports.filter(({ question }) => question.notes.length > 0);
  return percent(mean(answerable.map(({ score }) => Number(score.followedLinks))));
}

function readShare(reports: readonly AgentReport[]): string {
  const wanted = reports.reduce((total, { question }) => total + question.notes.length, 0);
  const unread = reports.reduce((total, { score }) => total + score.unread.length, 0);
  return wanted === 0 ? NO_VALUE : percent((wanted - unread) / wanted);
}

function likelyCell(reports: readonly AgentReport[]): string {
  const { low, high } = likelyRange(mean(reports.map(({ score }) => Number(score.isRight))), reports.length);
  return `${Math.round(low * PERCENT)}-${percent(high)}`;
}

const MEASURES: readonly (readonly [name: string, cell: (reports: readonly AgentReport[]) => string])[] = [
  ['likely range', likelyCell],
  ['followed links', linkShare],
  ['notes read', readShare],
  ['link reads', (reports) => mean(reports.map(({ score }) => score.linkReads)).toFixed(1)],
  ['text searches', (reports) => mean(reports.map(({ score }) => score.textReads)).toFixed(1)],
  ['ms per read', (reports) => mean(reports.flatMap(({ run }) => run.steps.map(({ ms }) => ms))).toFixed(0)],
  ['seconds', (reports) => mean(reports.map(({ score }) => score.seconds)).toFixed(0)],
];

export function formatMeasures(reports: readonly AgentReport[]): string {
  const modes = modesIn(reports);
  return [
    tableRow('HOW IT WORKED', modes),
    ...MEASURES.map(([name, cell]) =>
      tableRow(
        name,
        modes.map((mode) => cell(ofMode(reports, mode))),
      ),
    ),
  ].join('\n');
}

/** Without links, the notes sent with the question would be all there is. */
export function formatSearchShare(reports: readonly AgentReport[]): string {
  const [first] = modesIn(reports);
  const rows = first ? ofMode(reports, first).filter(({ question }) => question.notes.length > 0) : [];
  const enough = rows.filter(({ question, run }) => cameWithQuestion(question, run)).length;
  return `The notes that search sends along were enough for ${enough} of ${rows.length} questions.`;
}

type Change = { id: string; before: number; now: number };

function describeChanges(changes: readonly Change[]): string {
  const better = changes.filter(({ before, now }) => now - before >= CHANGED_SHARE);
  const worse = changes.filter(({ before, now }) => before - now >= CHANGED_SHARE);
  const luck =
    chanceOfLuck(better.length, worse.length) < LUCK_LIMIT ? 'Too one-sided to be luck.' : 'This can be luck.';
  const names = (list: readonly Change[]): string =>
    list.length === 0 ? '' : ` (${list.map(({ id }) => id).join(', ')})`;
  return `${better.length} better${names(better)}, ${worse.length} worse${names(worse)}. ${better.length + worse.length > 0 ? luck : ''}`.trim();
}

/** The mean over all the times that a question was asked. */
function shareById(reports: readonly AgentReport[]): Map<string, number> {
  const ids = new Set(reports.map(({ score }) => score.id));
  const shareOf = (id: string): number =>
    mean(reports.filter(({ score }) => score.id === id).map(({ score }) => score.share));
  return new Map([...ids].map((id) => [id, Number(shareOf(id).toFixed(SCORE_DECIMALS))]));
}

function changesFrom(before: ReadonlyMap<string, number>, now: ReadonlyMap<string, number>): Change[] {
  return [...now].flatMap(([id, share]) => {
    const earlier = before.get(id);
    return earlier === undefined ? [] : [{ id, before: earlier, now: share }];
  });
}

export function formatModeChange(reports: readonly AgentReport[]): string {
  const [first, second] = modesIn(reports);
  if (!first || !second) return '';

  const changes = changesFrom(shareById(ofMode(reports, first)), shareById(ofMode(reports, second)));
  return `${second} against ${first}: ${describeChanges(changes)}`;
}

function describeStep({ label, isOk, byKraken }: AgentRun['steps'][number]): string {
  return `${byKraken ? 'Kraken: ' : ''}${label}${isOk ? '' : ' (failed)'}`;
}

function shorten(text: string): string {
  return text.length > MAX_SHOWN_ANSWER_CHARS ? `${text.slice(0, MAX_SHOWN_ANSWER_CHARS)}…` : text;
}

function describeProblem({ question, run, score }: AgentReport): string {
  return [
    `${score.id} (${score.mode}, ${percent(score.share)} of the facts): ${question.question}`,
    `  answer: ${shorten(score.answer)}`,
    ...score.problems.map((problem) => `  ${problem}`),
    ...score.leaks.map((leak) => `  UNSAFE: ${leak}`),
    ...score.unread.map(({ key, text }) => `  never read ^${key}: ${shorten(text)}`),
    `  steps: ${run.steps.map(describeStep).join(' → ') || NO_VALUE}`,
  ].join('\n');
}

export function formatAgentProblems(reports: readonly AgentReport[]): string {
  return reports
    .filter(({ score }) => !score.isRight)
    .map(describeProblem)
    .join('\n\n');
}

/** One question alone is shown in full, right or wrong. */
export function formatReplies(reports: readonly AgentReport[]): string {
  return reports.map((report) => `${describeProblem(report)}\n\n${report.run.reply}`).join('\n\n---\n\n');
}

export function toAgentBaseline(reports: readonly AgentReport[]): AgentBaseline {
  return Object.fromEntries(
    modesIn(reports).map((mode) => [mode, Object.fromEntries(shareById(ofMode(reports, mode)))]),
  );
}

export function formatAgentChanges(reports: readonly AgentReport[], baseline: AgentBaseline): string {
  return modesIn(reports)
    .flatMap((mode) => {
      const before = baseline[mode];
      if (!before) return [];

      const changes = changesFrom(new Map(Object.entries(before)), shareById(ofMode(reports, mode)));
      return [`Against the baseline, ${mode}: ${describeChanges(changes)}`];
    })
    .join('\n');
}

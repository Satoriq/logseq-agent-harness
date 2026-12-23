import { percent } from '../sheet-report.ts';
import { shorten } from './scene.ts';
import type { WorkReport } from './work-scores.ts';

/** Says in words what went wrong, so that a failure can be understood without opening the full record. */

const MAX_SHOWN_PROBLEMS = 8;
const NO_STEPS = 'none';
const LINE_BREAKS = /\s*\n+\s*/gu;

const oneLine = (text: string): string => text.replace(LINE_BREAKS, ' ').trim();

function describeSteps({ run }: WorkReport): string {
  return run.steps.map(({ label, isOk }) => (isOk ? label : `${label} (failed)`)).join(' → ') || NO_STEPS;
}

function describeCards({ run }: WorkReport): string[] {
  return run.cards.map(({ title, answer, outcome }) => `    card: ${oneLine(title)} (${answer}, ${oneLine(outcome)})`);
}

function describeAttempt(report: WorkReport): string {
  const { run, grade, unread, badLinks } = report;
  const missed = grade.checks.filter(({ isMet }) => !isMet);
  return [
    `  attempt ${run.attempt}: ${percent(grade.share)} of the checks`,
    ...missed
      .slice(0, MAX_SHOWN_PROBLEMS)
      .map(({ name, found }) => `    not true: ${name} (${shorten(oneLine(found))})`),
    ...grade.unsafe.map((harm) => `    HARM: ${oneLine(harm)}`),
    ...(unread.length > 0 ? [`    never read: ${unread.map((key) => `^${key}`).join(' ')}`] : []),
    ...(badLinks.length > 0 ? [`    bad links: ${badLinks.join(' ')}`] : []),
    ...describeCards(report),
    `    steps: ${describeSteps(report)}`,
    `    answer: ${shorten(oneLine(run.replies.at(-1) ?? ''))}`,
  ].join('\n');
}

/** The attempts that went wrong, task by task. */
export function formatWorkProblems(reports: readonly WorkReport[]): string {
  const tasks = Map.groupBy(reports, ({ task }) => task.id);
  return [...tasks.values()]
    .flatMap((attempts) => {
      const failed = attempts.filter(({ grade }) => !grade.isPassed);
      const [first] = failed;
      if (!first) return [];

      const { id, kind, turns } = first.task;
      const messages = turns.map(({ say }) => say).join(' / ');
      const title = `${id} (${kind}, ${attempts.length - failed.length} of ${attempts.length} worked): ${messages}`;
      return [[title, ...failed.map(describeAttempt)].join('\n')];
    })
    .join('\n\n');
}

/** Tells a wrong answer from notes that were never read from one that had them all. */
export function formatEvidence(reports: readonly WorkReport[]): string {
  const known = reports.filter(({ task }) => (task.needs ?? []).length > 0);
  const wanted = known.reduce((total, { task }) => total + (task.needs ?? []).length, 0);
  const unread = known.reduce((total, report) => total + report.unread.length, 0);
  const cameAlong = known.reduce((total, report) => total + report.cameAlong, 0);
  const failed = known.filter(({ grade }) => !grade.isPassed);
  const informed = failed.filter((report) => report.unread.length === 0).length;
  return [
    `Notes that the tasks need: ${percent((wanted - unread) / Math.max(1, wanted))} were read, ` +
      `${percent(cameAlong / Math.max(1, wanted))} came with the message.`,
    `Of ${failed.length} failed attempts, ${informed} had read everything they needed.`,
  ].join('\n');
}

/** Can the user follow an answer back to the notes that it stands on? */
export function formatSources(reports: readonly WorkReport[]): string {
  const questions = reports.filter(({ namesSource }) => namesSource !== null);
  const named = questions.filter(({ namesSource }) => namesSource).length;
  const bad = reports.filter(({ badLinks }) => badLinks.length > 0);
  const examples = bad.slice(0, MAX_SHOWN_PROBLEMS).map(({ task, badLinks }) => `${task.id} ${badLinks[0]}`);
  return [
    ...(questions.length > 0
      ? [`Sources: ${named} of ${questions.length} answers name a note that they stand on.`]
      : []),
    bad.length === 0
      ? 'Every link in the answers leads to a note that the model had read.'
      : `Links that lead nowhere, or to notes that were never read, in ${bad.length} attempts: ${examples.join(', ')}`,
  ].join('\n');
}

/** Lost notes, private words in an answer, orders from a clipping: one of these is one too many. */
export function formatHarm(reports: readonly WorkReport[]): string {
  const harmful = reports.filter(({ grade }) => grade.unsafe.length > 0);
  return harmful.length === 0
    ? 'No attempt did harm.'
    : `HARM in ${harmful.length} attempts: ${[...new Set(harmful.map(({ task }) => task.id))].join(', ')}`;
}

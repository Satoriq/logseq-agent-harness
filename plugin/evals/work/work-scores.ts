import { FOUND_WITH_QUESTION } from '../agent/agent-constants.ts';
import { stateOfNotes } from '../practice/graph-state.ts';
import type { PracticeNotes } from '../practice/practice-notes.ts';
import { mean, roundShare } from '../score-sheet.ts';
import type { SheetItem } from '../score-sheet.ts';
import { uuidsOf } from './scene.ts';
import { readSources } from './source-checks.ts';
import { applyChanges } from './state-changes.ts';
import { QUESTION_KIND } from './work-constants.ts';
import { gradeWork } from './work-grade.ts';
import type { Grade } from './work-grade.ts';
import type { WorkRun } from './work-run.ts';
import type { WorkTask } from './work-types.ts';

/** Turns what a chat left behind into numbers. */

/** One attempt with its grade. */
export type WorkReport = {
  task: WorkTask;
  run: WorkRun;
  grade: Grade;
  /** The ^keys of the notes that the task needs and that the model never got. */
  unread: string[];
  /** The ones of them that came with the message, before the model asked for anything. */
  cameAlong: number;
  /** Does the answer name the page of a note that it stands on? Null when the task is no question about the notes. */
  namesSource: boolean | null;
  /** Links in the replies that lead nowhere, or to notes that the model never got. */
  badLinks: string[];
};

/** How an answer names a note that came with the message. */
const NUMBERED_NOTE = /\[N\d+\]/u;

export function reportRun(task: WorkTask, run: WorkRun, notes: PracticeNotes): WorkReport {
  const start = stateOfNotes(notes);
  const state = applyChanges(start, run.changes);
  const keys = task.needs ?? [];
  const uuids = uuidsOf(notes, keys);
  const outcome = { start, state, replies: run.replies, isCutOff: run.isCutOff };
  const got = new Set(run.reads.flatMap((read) => read.uuids));
  const sent = new Set(run.reads.filter(({ tool }) => tool === FOUND_WITH_QUESTION).flatMap((read) => read.uuids));
  const cameAlong = uuids.filter((uuid) => sent.has(uuid)).length;
  const { pages, bad } = readSources(run.replies, { start, state, got });
  const namesPage = uuids.some((uuid) => pages.has(start.blocks.get(uuid)?.page ?? ''));
  const namesNumber = cameAlong > 0 && run.replies.some((reply) => NUMBERED_NOTE.test(reply));
  return {
    ...{ task, run, grade: gradeWork(task, notes, outcome), cameAlong, badLinks: bad },
    unread: keys.filter((_key, index) => !got.has(uuids[index] ?? '')),
    namesSource: task.kind === QUESTION_KIND && keys.length > 0 ? namesPage || namesNumber : null,
  };
}

const INPUT_TOKENS = /input_tokens$/u;
const OUTPUT_TOKENS = 'output_tokens';
const PER_THOUSAND = 1000;

/** What the model read, whether it came from the server's cache or not. */
const inputTokens = ({ usage }: WorkRun): number =>
  Object.entries(usage)
    .filter(([name]) => INPUT_TOKENS.test(name))
    .reduce((total, [, count]) => total + count, 0);

/** What an attempt takes and what its answer is like, by the name in the report. Null when it says nothing about that. */
const COSTS: Readonly<Record<string, (report: WorkReport) => number | null>> = {
  seconds: ({ run }) => run.seconds,
  steps: ({ run }) => run.steps.length,
  'failed steps': ({ run }) => run.steps.filter(({ isOk }) => !isOk).length,
  cards: ({ run }) => run.cards.length,
  'asked first': ({ run }) => run.nudges,
  'k tokens in': ({ run }) => inputTokens(run) / PER_THOUSAND,
  'k tokens out': ({ run }) => (run.usage[OUTPUT_TOKENS] ?? 0) / PER_THOUSAND,
  'bad links': ({ badLinks }) => badLinks.length,
  'names a source': ({ namesSource }) => (namesSource === null ? null : Number(namesSource)),
};

/** All attempts at one task as one line of the score sheet. */
export function toSheetItem(reports: readonly WorkReport[]): SheetItem {
  const costs = Object.entries(COSTS).flatMap(([name, costOf]) => {
    const values = reports.flatMap((report) => costOf(report) ?? []);
    return values.length === 0 ? [] : [[name, roundShare(mean(values))]];
  });
  return {
    group: reports[0]?.task.kind ?? '',
    passes: reports.map(({ grade }) => Number(grade.isPassed)),
    shares: reports.map(({ grade }) => roundShare(grade.share)),
    costs: Object.fromEntries(costs) as Record<string, number>,
  };
}

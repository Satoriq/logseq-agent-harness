import { MS_PER_SECOND } from '../../../core/src/shared/units.ts';
import { OpenThings, workInPlaces } from '../practice/open-things.ts';
import { PracticeFailure } from '../practice/logseq-root.ts';
import { practicePlan } from '../practice/practice-graph.ts';
import type { GraphPlan } from '../practice/practice-graph.ts';
import type { PracticeNotes } from '../practice/practice-notes.ts';
import { practiceBase } from '../practice/practice-place.ts';
import { CHECK_TIMEOUT_MS, HARNESS_ERROR, HARNESS_TEXT, LONG_CHECK_TIMEOUT_MS } from './harness-constants.ts';
import { HarnessLab } from './harness-lab.ts';
import type { LabOptions } from './harness-lab.ts';
import type { HarnessCheck } from './harness-types.ts';

export type PlannedCheck = { group: string; check: HarnessCheck };

export type CheckResult = PlannedCheck & {
  /** What happened instead. Null when the check holds. */
  found: string | null;
  /** Why this says nothing about the program, such as a graph that could not be opened. Null when it counts. */
  error: string | null;
  /** What the check has measured. */
  costs: Record<string, number>;
  seconds: number;
};

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * A short check that does not end has found a program that hangs. A long one does so much that the computer can have been
 * too busy for it, so then nothing is known, and it is done once more.
 */
function inTime<Value>(work: Promise<Value>, isLong = false): Promise<Value> {
  const { promise, reject } = Promise.withResolvers<never>();
  const limit = isLong ? LONG_CHECK_TIMEOUT_MS : CHECK_TIMEOUT_MS;
  const tooLong = HARNESS_ERROR.tooLong(limit);
  const timer = setTimeout(() => reject(isLong ? new PracticeFailure(tooLong) : new Error(tooLong)), limit);
  return Promise.race([work, promise]).finally(() => clearTimeout(timer));
}

type Outcome = Pick<CheckResult, 'found' | 'error'>;

/**
 * A program that stops in the middle of a check does not do what the check wants, so that counts as not true. But when
 * the practice graph itself does not work, nothing is known.
 */
const outcomeOf = (failure: unknown): Outcome =>
  failure instanceof PracticeFailure
    ? { found: null, error: messageOf(failure) }
    : { found: messageOf(failure), error: null };

async function runCheck(
  planned: PlannedCheck,
  options: Omit<LabOptions, 'config'>,
  open: OpenThings,
): Promise<CheckResult> {
  const start = Date.now();
  const secondsSoFar = (): number => (Date.now() - start) / MS_PER_SECOND;
  const opened = await open
    .open(() => HarnessLab.open({ ...options, config: planned.check.config ?? {} }))
    .catch(messageOf);
  if (typeof opened === 'string') return { ...planned, found: null, error: opened, costs: {}, seconds: secondsSoFar() };

  const { thing: lab, close } = opened;
  const outcome = await inTime(planned.check.run(lab), planned.check.isLong).then(
    (found): Outcome => ({ found, error: null }),
    outcomeOf,
  );
  await close();
  return { ...planned, ...outcome, costs: lab.costs, seconds: secondsSoFar() };
}

function verdictOf({ found, error }: CheckResult): string {
  if (error !== null) return HARNESS_TEXT.noResult;

  return found === null ? HARNESS_TEXT.holds : HARNESS_TEXT.fails;
}

export type RunOptions = {
  notes: PracticeNotes;
  /** The graph that these notes are written into. The one of all evals when left out. */
  plan?: GraphPlan;
  /** How many labs are open at the same time. */
  places: number;
};

/** Runs the checks, each one in a lab of its own, so that none can depend on another. */
export async function runChecks(
  planned: readonly PlannedCheck[],
  { notes, plan = practicePlan(notes.pages), places }: RunOptions,
): Promise<CheckResult[]> {
  const open = new OpenThings();
  const base = await practiceBase(plan, open);
  const results = new Map<PlannedCheck, CheckResult>();

  const work = async (entry: PlannedCheck, slot: number): Promise<void> => {
    const result = await runCheck(entry, { slot, base, notes }, open);
    results.set(entry, result);
    const verdict = verdictOf(result).padEnd(HARNESS_TEXT.holds.length);
    console.log(`${results.size}/${planned.length} ${verdict} ${entry.check.id} (${Math.round(result.seconds)} s)`);
    // The second try has its own reason, so this one would be lost.
    if (result.error !== null) console.log(`  ${result.error.trim()}`);
  };

  const [timed = [], others = []] = [true, false].map((isTimed) =>
    planned.filter(({ check }) => (check.isTimed ?? false) === isTimed),
  );

  try {
    await workInPlaces(others, { places }, work);
    await workInPlaces(timed, { places: 1 }, work);
    // Once more, but one at a time: the computer can have been too busy for them.
    const unknown = planned.filter((entry) => results.get(entry)?.error !== null);
    await workInPlaces(unknown, { places: 1 }, work);
  } finally {
    await open.closeAll();
  }

  return planned.flatMap((entry) => results.get(entry) ?? []);
}

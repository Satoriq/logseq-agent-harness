import { FULL_PLAN } from '../agent/agent-constants.ts';
import { PracticeFailure } from '../practice/logseq-root.ts';
import { OpenThings, workInPlaces } from '../practice/open-things.ts';
import { practicePlan } from '../practice/practice-graph.ts';
import { practiceBase, PracticePlace } from '../practice/practice-place.ts';
import { openPracticeSearch } from '../practice/practice-search.ts';
import type { PracticeSearch } from '../practice/practice-search.ts';
import { percent } from '../sheet-report.ts';
import { attemptTask } from './work-attempt.ts';
import type { Attempt, WorkSetup } from './work-attempt.ts';
import { WORK_TEXT } from './work-constants.ts';
import type { WorkOptions } from './work-options.ts';
import type { WorkRun } from './work-run.ts';
import { reportRun } from './work-scores.ts';
import type { WorkTask } from './work-types.ts';

export type PlannedTask = { task: WorkTask; attempt: number };

export type WorkPlan = Pick<WorkOptions, 'model' | 'planLimit' | 'places'> &
  Pick<WorkSetup, 'notes' | 'transcripts'> & {
    search: WorkOptions['search'];
    /** Saves an attempt as soon as it is done. */
    keep: (run: WorkRun) => Promise<void>;
  };

function lineFor({ task, attempt }: PlannedTask, { run }: Attempt, { notes }: WorkSetup): string {
  if (run.error !== null) return `${WORK_TEXT.noResult} ${task.id} (${attempt}): ${run.error}`;

  const { grade } = reportRun(task, run, notes);
  const verdict = grade.isPassed ? WORK_TEXT.passed : percent(grade.share);
  return `${verdict.padEnd(WORK_TEXT.passed.length)} ${task.id} (${attempt}), ${run.steps.length} steps, ${run.seconds} s`;
}

/** One graph that does not work must not end a long run. Its task is missing then, and --continue does it. */
const skipBroken =
  ({ task, attempt }: PlannedTask) =>
  (error: unknown): void => {
    if (!(error instanceof PracticeFailure)) throw error;

    console.log(`${WORK_TEXT.noResult} ${task.id} (${attempt}): ${error.message}`);
  };

/** Does the tasks, several at a time, until all are done or the plan is nearly used up. */
export async function doTasks(planned: readonly PlannedTask[], plan: WorkPlan): Promise<void> {
  const { notes, model, transcripts, planLimit } = plan;
  const open = new OpenThings();
  const base = await practiceBase(practicePlan(notes.pages), open);
  const search: PracticeSearch | null =
    plan.search && (await openPracticeSearch(base.template, notes.pages, plan.search));
  const closeSearch = search && open.add(search.close);
  const setup: WorkSetup = { model, notes, transcripts, rag: search?.rag ?? null };
  let used = 0;
  let done = 0;

  const work = async (entry: PlannedTask, slot: number): Promise<void> => {
    const { thing: place, close } = await open.open(() => PracticePlace.open(slot, base));

    try {
      const result = await attemptTask(entry, place, setup);
      used = Math.max(used, result.plan?.used ?? 0);
      await plan.keep(result.run);
      done += 1;
      console.log(`${done}/${planned.length} ${lineFor(entry, result, setup)}`);
    } finally {
      await close();
    }
  };

  try {
    await workInPlaces(planned, { places: plan.places, isEnough: () => used >= planLimit }, (entry, slot) =>
      work(entry, slot).catch(skipBroken(entry)),
    );
    if (used > 0) console.log(`Claude plan: ${Math.round(used * FULL_PLAN)} % used.`);
    if (used >= planLimit && done < planned.length) console.log(WORK_TEXT.planLimit);
  } finally {
    await closeSearch?.();
    await open.closeAll();
  }
}

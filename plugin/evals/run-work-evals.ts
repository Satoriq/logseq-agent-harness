/**
 * Lets the assistant work in a practice graph: find things out, put notes in order, go on with projects. Afterwards it
 * compares the graph and the answer with what each task asks for. Every task gets a fresh copy of the graph.
 *
 * Each copy has an Orchestrator of its own that can reach nothing else. With Claude, this uses your Claude plan.
 *
 *   npm run evals:work                                every task once
 *   npm run evals:work -- --repeat=3                  three times, because one attempt can be luck
 *   npm run evals:work -- --only=find,handover        some kinds of task, or some task ids
 *   npm run evals:work -- --weak-in=work-sonnet       only the tasks that do not always work in this score sheet
 *   npm run evals:work -- --label=new-search          the name for the results, to compare them later
 *   npm run evals:work -- --model=opus                another model; --provider=codex or ollama for another program
 *   npm run evals:work -- --search=off                without search by meaning, as before the index is built
 *   npm run evals:work -- --continue                  keep the saved attempts, do only what is missing
 *   npm run evals:work -- --plan-limit=95             start no task once 95 % of the plan is used (90 when left out)
 *   npm run evals:work -- --report                    only grade the saved attempts again, without a model
 *   npm run evals:work -- --save                      keep the result as the new baseline
 */
import { ORCHESTRATOR_VERSION } from '../../core/src/contracts/orchestrator-version.ts';
import { practiceImports } from './practice/practice-edn.ts';
import { practiceFingerprint } from './practice/practice-graph.ts';
import { readPracticeNotes } from './practice/practice-notes.ts';
import type { PracticeNotes } from './practice/practice-notes.ts';
import { CLAUDE_PROVIDER } from './agent/agent-constants.ts';
import { claudeVersion } from './agent/claude-program.ts';
import { checksVersion, programVersion } from './program-version.ts';
import { mean, readSheet, writeSheet } from './score-sheet.ts';
import type { ScoreSheet } from './score-sheet.ts';
import { formatCosts, formatSheet, WEAK_IN } from './sheet-report.ts';
import { WORK_ERROR } from './work/work-constants.ts';
import { readWorkOptions } from './work/work-options.ts';
import type { WorkOptions } from './work/work-options.ts';
import { formatEvidence, formatHarm, formatSources, formatWorkProblems } from './work/work-report.ts';
import type { WorkRun } from './work/work-run.ts';
import { RUNS_FOLDER, runsToContinue, runsToGrade, writeRuns } from './work/saved-runs.ts';
import type { SavedRuns } from './work/saved-runs.ts';
import { doTasks } from './work/work-runner.ts';
import type { PlannedTask } from './work/work-runner.ts';
import { reportRun, toSheetItem } from './work/work-scores.ts';
import type { WorkReport } from './work/work-scores.ts';
import { inputOf, readWorkTasks } from './work/work-tasks.ts';
import type { WorkTask } from './work/work-types.ts';

const EVAL_NAME = 'work';
const ISO_DAY_CHARS = 10;

const isSame = (run: WorkRun, { task, attempt }: PlannedTask): boolean =>
  run.id === task.id && run.attempt === attempt && run.input === inputOf(task);

/** Every task once before any is done again: a run that is cut off still has an attempt at each. */
function planTasks(tasks: readonly WorkTask[], repeat: number): PlannedTask[] {
  return Array.from({ length: repeat }, (_, index) => index + 1).flatMap((attempt) =>
    tasks.map((task) => ({ task, attempt })),
  );
}

async function chooseTasks({ only, weakIn }: WorkOptions): Promise<WorkTask[]> {
  const sheet = weakIn === undefined ? null : await readSheet(weakIn);
  if (weakIn !== undefined && !sheet) throw new Error(WORK_ERROR.noSheet);

  const tasks = (await readWorkTasks())
    .filter(({ id, kind }) => only === undefined || only.includes(id) || only.includes(kind))
    .filter(({ id }) => !sheet || mean(sheet.items[id]?.passes ?? []) < 1);
  if (tasks.length === 0) throw new Error(WORK_ERROR.noTask);

  return tasks;
}

async function describeRun(options: WorkOptions, notes: PracticeNotes): Promise<Record<string, string>> {
  const { model, label, search, weakIn } = options;
  return {
    ...{ eval: EVAL_NAME, label, date: new Date().toISOString().slice(0, ISO_DAY_CHARS) },
    ...{ provider: model.provider, model: model.model, effort: model.effort, search: search ?? 'off' },
    ...{ orchestrator: ORCHESTRATOR_VERSION, program: await programVersion() },
    ...(model.provider === CLAUDE_PROVIDER ? { 'claude code': await claudeVersion() } : {}),
    ...(weakIn === undefined ? {} : { [WEAK_IN]: weakIn }),
    ...{ 'tasks and checks': await checksVersion(EVAL_NAME), notes: practiceFingerprint(practiceImports(notes.pages)) },
  };
}

/** The attempts that are there already, and then the ones that are still to do. */
async function collectRuns(planned: PlannedTask[], options: WorkOptions, notes: PracticeNotes): Promise<SavedRuns> {
  const name = `${EVAL_NAME}-${options.label}`;
  const about = await describeRun(options, notes);
  if (options.report) return runsToGrade(name, about.notes ?? '');

  const runs = options.continue ? await runsToContinue(name, about) : [];
  const missing = planned.filter((entry) => !runs.some((run) => isSame(run, entry)));
  if (missing.length === 0) return { about, runs };

  await doTasks(missing, {
    ...options,
    notes,
    transcripts: new URL(`transcripts/${options.label}/`, RUNS_FOLDER),
    keep: async (run) => {
      runs.push(run);
      await writeRuns(name, { about, runs });
    },
  });
  return { about, runs };
}

function toSheet(reports: readonly WorkReport[], about: Record<string, string>): ScoreSheet {
  const models = [...new Set(reports.flatMap(({ run }) => run.models))].join(', ');
  const tasks = Map.groupBy(reports, ({ task }) => task.id);
  return {
    about: { ...about, ...(models === '' ? {} : { 'full model name': models }) },
    items: Object.fromEntries([...tasks].map(([id, attempts]) => [id, toSheetItem(attempts)])),
  };
}

const options = readWorkOptions(process.argv.slice(2));
if (options.save && (options.only ?? options.weakIn) !== undefined) throw new Error(WORK_ERROR.partBaseline);

const notes = await readPracticeNotes();
const planned = planTasks(await chooseTasks(options), options.repeat);
const { about, runs } = await collectRuns(planned, options, notes);
const reports = planned.flatMap(({ task, attempt }) => {
  const run = runs.find((candidate) => candidate.error === null && isSame(candidate, { task, attempt }));
  return run ? [reportRun(task, run, notes)] : [];
});
const sheet = toSheet(reports, about);
const missingCount = planned.length - reports.length;
const sections = [
  formatWorkProblems(reports),
  ...[formatSheet(sheet), formatCosts(sheet)],
  ...[formatEvidence(reports), formatSources(reports), formatHarm(reports)],
  missingCount > 0 ? `${missingCount} attempts are missing. Go on with --continue.` : '',
];
console.log(`\n${sections.filter((section) => section !== '').join('\n\n')}`);
await writeSheet(`${EVAL_NAME}-${options.label}`, sheet);
if (options.save && missingCount > 0) throw new Error(WORK_ERROR.notComplete);
if (options.save) await writeSheet(`${EVAL_NAME}-${options.label}`, sheet, true);

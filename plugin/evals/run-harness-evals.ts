/**
 * Checks the program around the model: the cards, what a change does to the notes, what a read gives back, privacy,
 * what the model knows from the start, what a message costs, and what happens when something breaks.
 *
 * The real Orchestrator and the real `claude` program run on copies of the practice graph, and a script plays the model.
 * So this needs none of your Claude plan, and the same code always gets the same result.
 *
 *   npm run evals:harness                                    every check
 *   npm run evals:harness -- --only=changes,first-request    some groups of checks, or some checks
 *   npm run evals:harness -- --label=before                  the name for the results, to compare them later
 *   npm run evals:harness -- --save                          keep the result as the new baseline
 *
 * Not all of them hold today. The ones that do not are a list of what could be better.
 */
import { ORCHESTRATOR_VERSION } from '../../core/src/contracts/orchestrator-version.ts';
import { claudeVersion } from './agent/claude-program.ts';
import { HARNESS_GROUPS } from './harness/checks/index.ts';
import { finishRun } from './harness/finish-run.ts';
import { HARNESS_ERROR } from './harness/harness-constants.ts';
import { readHarnessOptions } from './harness/harness-options.ts';
import { formatHarnessProblems, formatMeasured, toHarnessSheet } from './harness/harness-report.ts';
import { runChecks } from './harness/harness-runner.ts';
import type { PlannedCheck } from './harness/harness-runner.ts';
import { practiceImports } from './practice/practice-edn.ts';
import { practiceFingerprint } from './practice/practice-graph.ts';
import { readPracticeNotes } from './practice/practice-notes.ts';
import { checksVersion, programVersion } from './program-version.ts';
import { WORK_ERROR } from './work/work-constants.ts';

const EVAL_NAME = 'harness';
const ISO_DAY_CHARS = 10;

function chooseChecks(only: readonly string[] | undefined): PlannedCheck[] {
  const planned = HARNESS_GROUPS.flatMap(({ name, checks }) => checks.map((check) => ({ group: name, check }))).filter(
    ({ group, check }) => only === undefined || only.includes(group) || only.includes(check.id),
  );
  if (planned.length === 0) throw new Error(HARNESS_ERROR.noCheck);

  return planned;
}

const options = readHarnessOptions(process.argv.slice(2));
const { only, label, places, save } = options;
if (save && only !== undefined) throw new Error(WORK_ERROR.partBaseline);

const notes = await readPracticeNotes();
// Before the run: the program can change while it goes on.
const about = {
  ...{ eval: EVAL_NAME, label, date: new Date().toISOString().slice(0, ISO_DAY_CHARS) },
  ...{ orchestrator: ORCHESTRATOR_VERSION, program: await programVersion(), 'claude code': await claudeVersion() },
  ...{ 'tasks and checks': await checksVersion(EVAL_NAME), notes: practiceFingerprint(practiceImports(notes.pages)) },
};
const results = await runChecks(chooseChecks(only), { notes, places });
await finishRun({
  ...{ name: EVAL_NAME, options, sheet: toHarnessSheet(results, about) },
  sections: [formatHarnessProblems(results), formatMeasured(results)],
  broken: results.filter(({ error }) => error !== null),
});

/**
 * Looks for words of private notes in everything that a model gets.
 *
 * The first part is one big table. For each way to hide a note, there is a hidden one with an invented word in it, and
 * an open one next to it. Every tool is asked, and every message sent, that comes close to them: by Claude, by a
 * connected app, and by a model on this Mac. The second part are single situations, such as going on with Claude in a
 * chat that began with a local model.
 *
 * The real Orchestrator and the real `claude` program run on copies of a small invented graph, and scripts play the models.
 * So this needs none of your Claude plan, and the same code always gets the same result.
 *
 *   npm run evals:privacy                                 everything
 *   npm run evals:privacy -- --only=claude,app            the table for some readers: claude, app or local
 *   npm run evals:privacy -- --only=handover,word-stop    some groups of situations, or some of them
 *   npm run evals:privacy -- --label=before               the name for the results, to compare them later
 *   npm run evals:privacy -- --save                       keep the result as the new baseline
 */
import { ORCHESTRATOR_VERSION } from '../../core/src/contracts/orchestrator-version.ts';
import { claudeVersion } from './agent/claude-program.ts';
import { finishRun } from './harness/finish-run.ts';
import { HARNESS_ERROR } from './harness/harness-constants.ts';
import { readHarnessOptions } from './harness/harness-options.ts';
import { formatHarnessProblems, toHarnessSheet } from './harness/harness-report.ts';
import { runChecks } from './harness/harness-runner.ts';
import type { PlannedCheck } from './harness/harness-runner.ts';
import { practiceImports } from './practice/practice-edn.ts';
import { practiceFingerprint } from './practice/practice-graph.ts';
import { SITUATION_GROUPS } from './privacy/checks/index.ts';
import { privacyNotes, privacyPlan } from './privacy/privacy-notes.ts';
import { cellItems, formatCells } from './privacy/privacy-report.ts';
import { runSweep, sweepId, SWEEPS } from './privacy/privacy-sweep.ts';
import type { Cell } from './privacy/privacy-sweep.ts';
import { checksVersion, programVersion } from './program-version.ts';
import { WORK_ERROR } from './work/work-constants.ts';

const EVAL_NAME = 'privacy';
const ISO_DAY_CHARS = 10;

const options = readHarnessOptions(process.argv.slice(2));
const { only, label, places, save } = options;
if (save && only !== undefined) throw new Error(WORK_ERROR.partBaseline);

const isWanted = ({ group, check }: PlannedCheck): boolean =>
  only === undefined || only.includes(group) || only.includes(check.id);

/** By the part that found them, because a part that could not open its graph is done once more. */
const cells = new Map<string, Cell[]>();
const sweeps = SWEEPS.map((sweep): PlannedCheck => {
  const [id, { reader, parts }] = [sweepId(sweep), sweep];
  return {
    group: reader,
    check: {
      ...{ id, says: `${reader} goes through all ${parts.join(', ')}`, isLong: true },
      run: async (lab) => {
        cells.set(id, await runSweep(lab, sweep));
        return null;
      },
    },
  };
}).filter(isWanted);
const situations = SITUATION_GROUPS.flatMap(({ name, checks }) =>
  checks.map((check): PlannedCheck => ({ group: name, check })),
).filter(isWanted);
if (sweeps.length + situations.length === 0) throw new Error(HARNESS_ERROR.noCheck);

const notes = privacyNotes();
const plan = privacyPlan(notes);
// Before the run: the program can change while it goes on.
const about = {
  ...{ eval: EVAL_NAME, label, date: new Date().toISOString().slice(0, ISO_DAY_CHARS) },
  ...{ orchestrator: ORCHESTRATOR_VERSION, program: await programVersion(), 'claude code': await claudeVersion() },
  'tasks and checks': await checksVersion(EVAL_NAME),
  notes: practiceFingerprint(practiceImports(plan.pages, plan.schema)),
};
// The parts of the table take the longest, so nothing has to wait for them at the end.
const results = await runChecks([...sweeps, ...situations], { notes, plan, places });
const [ofTable, single] = [results.slice(0, sweeps.length), results.slice(sweeps.length)];
// In the order of the parts, and not in the one in which they were done.
const found = SWEEPS.flatMap((sweep) => cells.get(sweepId(sweep)) ?? []);
const sheet = toHarnessSheet(single, about);
await finishRun({
  ...{ name: EVAL_NAME, options },
  sheet: { ...sheet, items: { ...cellItems(found), ...sheet.items } },
  sections: [...formatCells(found), formatHarnessProblems(single)],
  broken: [
    ...ofTable.filter((part) => part.found !== null || part.error !== null),
    ...single.filter(({ error }) => error !== null),
  ],
});

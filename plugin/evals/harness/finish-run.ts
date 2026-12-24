import { writeSheet } from '../score-sheet.ts';
import type { ScoreSheet } from '../score-sheet.ts';
import { formatSheet } from '../sheet-report.ts';
import { WORK_ERROR } from '../work/work-constants.ts';
import type { HarnessOptions } from './harness-options.ts';
import type { CheckResult } from './harness-runner.ts';

/** What a run without a model ends with: the report, the score sheet, and the baseline if you asked for one. */

export type FinishedRun = {
  /** The kind of eval, with which the name of the score sheet begins. */
  name: string;
  options: HarnessOptions;
  sheet: ScoreSheet;
  /** The report, part by part. Empty parts are left out. */
  sections: readonly string[];
  /** Checks that say nothing, because the graph could not be opened, for example. */
  broken: readonly CheckResult[];
};

export async function finishRun({ name, options, sheet, sections, broken }: FinishedRun): Promise<void> {
  const parts = [
    ...sections,
    formatSheet(sheet),
    ...broken.map(({ check, error, found }) => `No result for ${check.id}: ${error ?? found}`),
  ];
  console.log(`\n${parts.filter((part) => part !== '').join('\n\n')}`);
  const { label, save } = options;
  await writeSheet(`${name}-${label}`, sheet);
  if (save && broken.length > 0) throw new Error(WORK_ERROR.notComplete);
  if (save) await writeSheet(`${name}-${label}`, sheet, true);
}

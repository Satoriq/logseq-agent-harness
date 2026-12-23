/**
 * Compares two runs of the same evals, for example before and after a change to the search, the prompt or a tool.
 *
 *   npm run evals:compare -- work-before work-after
 *
 * The names are those of the score sheets: the kind of eval and your --label. Baselines have such names too.
 */
import { readSheet } from './score-sheet.ts';
import type { ScoreSheet } from './score-sheet.ts';
import { formatComparison } from './sheet-report.ts';

async function sheetNamed(name: string | undefined): Promise<ScoreSheet> {
  if (name === undefined) throw new Error('Name two score sheets: npm run evals:compare -- work-before work-after');

  const sheet = await readSheet(name);

  if (!sheet) {
    throw new Error(`There is no score sheet "${name}" in plugin/evals/.runs/sheets or plugin/evals/baselines.`);
  }

  return sheet;
}

const [before, after] = process.argv.slice(2);
console.log(formatComparison(await sheetNamed(before), await sheetNamed(after)));

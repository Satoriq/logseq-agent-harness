import type { ScoreSheet } from '../score-sheet.ts';
import type { CheckResult } from './harness-runner.ts';

/** Says in words which checks do not hold, and what the program did instead. */

const COST_DECIMALS = 1;

const describeProblem = ({ check, found }: CheckResult): string => `  ${check.id}: ${check.says}\n    but: ${found}`;

/** What is not true today, group by group. */
export function formatHarnessProblems(results: readonly CheckResult[]): string {
  const failed = Map.groupBy(
    results.filter(({ found }) => found !== null),
    ({ group }) => group,
  );
  return [...failed].map(([group, of]) => [group, ...of.map(describeProblem)].join('\n')).join('\n\n');
}

/** What the checks have measured, for example how long the first request is. */
export function formatMeasured(results: readonly CheckResult[]): string {
  const rows = results
    .filter(({ costs }) => Object.keys(costs).length > 0)
    .map(({ check, costs }) => {
      const numbers = Object.entries(costs).map(([name, value]) => `${name} ${Number(value.toFixed(COST_DECIMALS))}`);
      return `  ${check.id}: ${numbers.join(', ')}`;
    });
  return rows.length === 0 ? '' : ['MEASURED', ...rows].join('\n');
}

export function toHarnessSheet(results: readonly CheckResult[], about: Record<string, string>): ScoreSheet {
  const counted = results.filter(({ error }) => error === null);
  return {
    about,
    isExact: true,
    items: Object.fromEntries(
      counted.map(({ group, check, found, costs }) => {
        const pass = Number(found === null);
        return [check.id, { group, passes: [pass], shares: [pass], costs }];
      }),
    ),
  };
}

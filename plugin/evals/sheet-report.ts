import { flipRate, luckOf, smallestSureChange } from './luck.ts';
import type { AttemptPair } from './luck.ts';
import { mean } from './score-sheet.ts';
import type { ScoreSheet, SheetItem } from './score-sheet.ts';
import { likelyRange } from './search-scores.ts';

/** Shows one score sheet as a table, or two of them side by side. */

const NAME_WIDTH = 26;
const CELL_WIDTH = 13;
const PERCENT = 100;
const NO_VALUE = '-';
const ALL = 'all';
const PER_TASK = 'PER TASK';
/** A difference that luck alone would show less often than this is called a real one. */
const LUCK_LIMIT = 0.05;
/** From this difference in its pass rate on, a task is named as better or worse. */
const NAMED_DIFFERENCE = 0.34;
const COST_DECIMALS = 1;

type Item = SheetItem & { id: string };
type Pair = { id: string; before: Item; after: Item };

export const percent = (share: number): string => `${Math.round(share * PERCENT)} %`;

/** "+4" or "-4", in points of a percentage. */
function points(difference: number): string {
  const rounded = Math.round(difference * PERCENT);
  return rounded > 0 ? `+${rounded}` : String(rounded);
}

export function tableRow(name: string, cells: readonly string[]): string {
  return name.padEnd(NAME_WIDTH) + cells.map((cell) => cell.padStart(CELL_WIDTH)).join('');
}

const itemsOf = ({ items }: ScoreSheet): Item[] => Object.entries(items).map(([id, item]) => ({ id, ...item }));

const passRate = (items: readonly Item[]): number => mean(items.map(({ passes }) => mean(passes)));
const shareRate = (items: readonly Item[]): number => mean(items.map(({ shares }) => mean(shares)));

/** The share of the tasks that worked in every attempt. The user of an assistant does not get a second one. */
const steadyRate = (items: readonly Item[]): number =>
  mean(items.map(({ passes }) => Number(passes.length > 0 && passes.every((pass) => pass === 1))));

/** Calls `row` for each group and then for everything together. */
function perGroup<Entry>(
  entries: readonly Entry[],
  groupOf: (entry: Entry) => string,
  row: (name: string, of: Entry[]) => string,
): string[] {
  const groups = Map.groupBy(entries, groupOf);
  return [...[...groups].map(([name, of]) => row(name, of)), ...(groups.size > 1 ? [row(ALL, [...entries])] : [])];
}

function rangeCell(items: readonly Item[]): string {
  const { low, high } = likelyRange(passRate(items), items.length);
  return `${Math.round(low * PERCENT)}-${percent(high)}`;
}

type Column = { name: string; cell: (items: readonly Item[]) => string };

const COUNT: Column = { name: 'tasks', cell: (items) => String(items.length) };
const PASSED: Column = { name: 'passed', cell: (items) => percent(passRate(items)) };
const SHARES: Column = { name: 'checks met', cell: (items) => percent(shareRate(items)) };
/** These only mean something where the same task can end well once and badly the next time. */
const LUCK_COLUMNS: readonly Column[] = [
  { name: 'likely range', cell: rangeCell },
  { name: 'every time', cell: (items) => percent(steadyRate(items)) },
];

function describeNoise(items: readonly Item[]): string {
  const flips = flipRate(items.map(({ passes }) => passes));
  return flips === null
    ? 'Every task was done once. Use --repeat=3 to see how much of this is luck.'
    : `Two attempts at the same task end differently in ${percent(flips)} of the cases.`;
}

/** One line for each group of tasks: how many worked, how sure that is, and what they took. */
export function formatSheet(sheet: ScoreSheet): string {
  const items = itemsOf(sheet);
  const columns = [COUNT, PASSED, ...(sheet.isExact ? [] : LUCK_COLUMNS), SHARES];
  const rows = perGroup(
    items,
    ({ group }) => group,
    (name, of) =>
      tableRow(
        name,
        columns.map(({ cell }) => cell(of)),
      ),
  );
  const names = columns.map(({ name }) => name);
  return [tableRow('', names), ...rows, ...(sheet.isExact ? [] : ['', describeNoise(items)])].join('\n');
}

const costNames = (items: readonly SheetItem[]): string[] => [
  ...new Set(items.flatMap(({ costs }) => Object.keys(costs))),
];

/** The average over the tasks in which this was measured. Null when it was measured in none. */
function averageCost(items: readonly SheetItem[], name: string): number | null {
  const costs = items.flatMap((item) => item.costs[name] ?? []);
  return costs.length === 0 ? null : mean(costs);
}

const costCell = (cost: number | null): string => cost?.toFixed(COST_DECIMALS) ?? NO_VALUE;

/** What one task takes on average: one line for each measure, one column for each group. */
export function formatCosts(sheet: ScoreSheet): string {
  const items = itemsOf(sheet);
  const groups = Map.groupBy(items, ({ group }) => group);
  const columns: [string, Item[]][] = [...groups, ...(groups.size > 1 ? [[ALL, items] as [string, Item[]]] : [])];
  const rows = costNames(items).map((name) =>
    tableRow(
      name,
      columns.map(([, of]) => costCell(averageCost(of, name))),
    ),
  );
  const heading = tableRow(
    PER_TASK,
    columns.map(([name]) => name),
  );
  return rows.length === 0 ? '' : [heading, ...rows].join('\n');
}

const pairOf = ({ before, after }: Pair): AttemptPair => ({ before: before.passes, after: after.passes });

const differenceOf = ({ before, after }: Pair): number => mean(after.passes) - mean(before.passes);

const beforeOf = (pairs: readonly Pair[]): Item[] => pairs.map(({ before }) => before);
const afterOf = (pairs: readonly Pair[]): Item[] => pairs.map(({ after }) => after);

type ChangeColumn = { name: string; cell: (pairs: readonly Pair[]) => string };

const LUCK: ChangeColumn = { name: 'luck', cell: (pairs) => luckOf(pairs.map(pairOf)).toFixed(2) };
const CHANGE_COLUMNS: readonly ChangeColumn[] = [
  { name: 'tasks', cell: (pairs) => String(pairs.length) },
  { name: 'before', cell: (pairs) => percent(passRate(beforeOf(pairs))) },
  { name: 'after', cell: (pairs) => percent(passRate(afterOf(pairs))) },
  { name: 'points', cell: (pairs) => points(passRate(afterOf(pairs)) - passRate(beforeOf(pairs))) },
  { name: 'checks', cell: (pairs) => points(shareRate(afterOf(pairs)) - shareRate(beforeOf(pairs))) },
];

function changeRows(pairs: readonly Pair[], isExact: boolean): string[] {
  const columns = isExact ? CHANGE_COLUMNS : [...CHANGE_COLUMNS, LUCK];
  const names = columns.map(({ name }) => name);
  const rows = perGroup(
    pairs,
    ({ before }) => before.group,
    (name, of) =>
      tableRow(
        name,
        columns.map(({ cell }) => cell(of)),
      ),
  );
  return [tableRow('', names), ...rows];
}

function describePair({ id, before, after }: Pair): string {
  const rate = ({ passes }: Item): string => `${passes.filter((pass) => pass === 1).length}/${passes.length}`;
  return `${id} (${rate(before)} → ${rate(after)})`;
}

function namedPairs(title: string, pairs: readonly Pair[]): string {
  return `${title}: ${pairs.length === 0 ? NO_VALUE : pairs.map(describePair).join(', ')}`;
}

const EXACT_VERDICT =
  'No model took part, so no pass and no failure here is luck. Only times differ from run to run, even without a change.';
/** In what a sheet is about: the run did only the tasks that did not always work in this other sheet. */
export const WEAK_IN = 'only tasks weak in';
const CHOSEN_WARNING =
  'NOT FAIR: the second run did only tasks that had failed in the first. Some of those work the next time by luck ' +
  'alone. Do them again without your change, and compare with that.';

/** Tasks that were picked for their bad results get better by themselves. */
const isUnfairChoice = (before: ScoreSheet, after: ScoreSheet): boolean =>
  after.about[WEAK_IN] !== undefined &&
  before.about[WEAK_IN] === undefined &&
  after.about[WEAK_IN] === `${before.about.eval ?? ''}-${before.about.label ?? ''}`;

function verdictOf(pairs: readonly Pair[]): string {
  const luck = luckOf(pairs.map(pairOf));
  const difference = mean(pairs.map(differenceOf));
  const sure = `With these attempts, a difference under ${points(smallestSureChange(pairs.map(pairOf)))} points can be luck.`;
  if (luck >= LUCK_LIMIT) return `No clear difference: luck alone does this in ${percent(luck)} of the cases. ${sure}`;

  return `${difference > 0 ? 'Better' : 'Worse'}, and more than luck: luck alone does this in ${percent(luck)} of the cases. ${sure}`;
}

function costRow(name: string, before: number | null, after: number | null): string {
  const change = before && after !== null ? `${points((after - before) / before)} %` : NO_VALUE;
  return tableRow(name, [costCell(before), costCell(after), change]);
}

function costRows(pairs: readonly Pair[]): string[] {
  const [before, after] = [beforeOf(pairs), afterOf(pairs)];
  return costNames([...before, ...after]).map((name) =>
    costRow(name, averageCost(before, name), averageCost(after, name)),
  );
}

/** What differs between the two runs besides the change itself. A comparison is only fair when it is one thing. */
function formatAbout(before: ScoreSheet, after: ScoreSheet): string[] {
  const names = [...new Set([...Object.keys(before.about), ...Object.keys(after.about)])];
  return names
    .filter((name) => before.about[name] !== after.about[name])
    .map((name) => `  ${name}: ${before.about[name] ?? NO_VALUE} → ${after.about[name] ?? NO_VALUE}`);
}

/** Compares two runs task by task. Tasks that only one of them has are left out. */
export function formatComparison(before: ScoreSheet, after: ScoreSheet): string {
  const pairs = itemsOf(before).flatMap((item) => {
    const other = after.items[item.id];
    return other ? [{ id: item.id, before: item, after: { id: item.id, ...other } }] : [];
  });
  const left = Object.keys({ ...before.items, ...after.items }).length - pairs.length;
  const isExact = before.isExact === true && after.isExact === true;
  return [
    ...['WHAT IS DIFFERENT', ...formatAbout(before, after), ''],
    ...[...changeRows(pairs, isExact), '', isExact ? EXACT_VERDICT : verdictOf(pairs)],
    ...(isUnfairChoice(before, after) ? [CHOSEN_WARNING] : []),
    namedPairs(
      'Better',
      pairs.filter((pair) => differenceOf(pair) >= NAMED_DIFFERENCE),
    ),
    namedPairs(
      'Worse',
      pairs.filter((pair) => -differenceOf(pair) >= NAMED_DIFFERENCE),
    ),
    ...(left > 0 ? [`${left} tasks are only in one of the two runs, so they do not count here.`] : []),
    ...['', tableRow(PER_TASK, ['before', 'after', 'change']), ...costRows(pairs)],
  ].join('\n');
}

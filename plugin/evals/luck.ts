import { mean } from './score-sheet.ts';

/**
 * Tells a real change from luck. A model does not answer the same way twice, so a few tasks always come out
 * differently in the next run, even when nothing was changed.
 */

/** The attempts at one task before and after a change: 1 for right, 0 for wrong. */
export type AttemptPair = { before: readonly number[]; after: readonly number[] };

/** Standard deviations that hold 95 % of a normal distribution. */
const CONFIDENCE_Z = 1.96;
/** Sums of thirds and sevenths that are the same number have to get the same name. */
const KEY_DECIMALS = 6;
const ROUNDING = 1e-6;

const count = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

/** In how many ways can `chosen` of `all` be picked? */
function waysToPick(all: number, chosen: number): number {
  let ways = 1;
  for (let index = 1; index <= chosen; index += 1) ways = (ways * (all - chosen + index)) / index;

  return ways;
}

type Chances = Map<string, number>;

/**
 * The differences that one task could show when the change did nothing: its right answers would then have fallen on
 * the attempts before and after it by chance.
 */
function chancesOf({ before, after }: AttemptPair): [difference: number, chance: number][] {
  const right = count(before) + count(after);
  const all = before.length + after.length;
  const fewest = Math.max(0, right - before.length);
  const most = Math.min(right, after.length);
  return Array.from({ length: most - fewest + 1 }, (_, index) => {
    const now = fewest + index;
    const ways = waysToPick(after.length, now) * waysToPick(before.length, right - now);
    return [now / after.length - (right - now) / before.length, ways / waysToPick(all, right)];
  });
}

function addTask(sums: Chances, task: readonly [number, number][]): Chances {
  const longer = new Map<string, number>();

  for (const [sum, chance] of sums) {
    for (const [difference, part] of task) {
      const key = (Number(sum) + difference).toFixed(KEY_DECIMALS);
      longer.set(key, (longer.get(key) ?? 0) + chance * part);
    }
  }

  return longer;
}

/**
 * How often a change that does nothing would show a difference at least this large, in either direction. It counts
 * every way in which the right answers could have fallen (an exact permutation test within each task).
 */
export function luckOf(pairs: readonly AttemptPair[]): number {
  const known = pairs.filter(({ before, after }) => before.length > 0 && after.length > 0);
  const seen = Math.abs(count(known.map(({ before, after }) => mean(after) - mean(before))));
  const start: Chances = new Map([['0', 1]]);
  const sums = known.map(chancesOf).reduce(addTask, start);
  const tolerance = ROUNDING * known.length;
  const chances = [...sums].filter(([sum]) => Math.abs(Number(sum)) >= seen - tolerance).map(([, chance]) => chance);
  return Math.min(1, count(chances));
}

/** How much the results of one task vary, as the variance of a single attempt. */
function variance(passes: readonly number[]): number {
  const share = mean(passes);
  return passes.length < 2 ? 0 : (share * (1 - share) * passes.length) / (passes.length - 1);
}

/** With a single attempt on each side, only the two together show how much a task varies. */
function spreadOf({ before, after }: AttemptPair): number {
  return before.length > 1 && after.length > 1
    ? variance(before) / before.length + variance(after) / after.length
    : variance([...before, ...after]) * (1 / before.length + 1 / after.length);
}

/** Differences in the pass rate that are smaller than this can be luck, with these many tasks and attempts. */
export function smallestSureChange(pairs: readonly AttemptPair[]): number {
  return (CONFIDENCE_Z * Math.sqrt(count(pairs.map(spreadOf)))) / Math.max(1, pairs.length);
}

/** How often two attempts at the same task end differently. Null when every task was done only once. */
export function flipRate(attempts: readonly (readonly number[])[]): number | null {
  const repeated = attempts.filter((passes) => passes.length > 1);
  return repeated.length === 0 ? null : mean(repeated.map((passes) => 2 * variance(passes)));
}

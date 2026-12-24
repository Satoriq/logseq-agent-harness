import assert from 'node:assert/strict';
import test from 'node:test';
import { flipRate, luckOf, smallestSureChange } from '../evals/luck.ts';
import type { AttemptPair } from '../evals/luck.ts';
import type { ScoreSheet, SheetItem } from '../evals/score-sheet.ts';
import { checksVersion } from '../evals/program-version.ts';
import { formatComparison, formatCosts, formatSheet, WEAK_IN } from '../evals/sheet-report.ts';
import { readWorkOptions } from '../evals/work/work-options.ts';

const pairs = (count: number, pair: AttemptPair): AttemptPair[] => Array.from({ length: count }, () => pair);

test('the same results before and after are never called a change', () => {
  assert.equal(luckOf(pairs(10, { before: [1], after: [1] })), 1);
  assert.equal(luckOf([...pairs(3, { before: [0], after: [1] }), ...pairs(3, { before: [1], after: [0] })]), 1);
});

test('luck is counted exactly: each task that changed could as well have changed the other way', () => {
  // Five tasks that failed before and work now: 2 of the 32 ways are as far from "no change" as this.
  assert.equal(luckOf(pairs(5, { before: [0], after: [1] })), 2 / 32);
  assert.equal(luckOf(pairs(6, { before: [0], after: [1] })), 2 / 64);
  // Tasks that came out the same say nothing about luck.
  assert.equal(luckOf([...pairs(6, { before: [0], after: [1] }), ...pairs(50, { before: [1], after: [1] })]), 2 / 64);
});

test('repeats of one task are compared within that task', () => {
  // 3 wrong, then 3 right: 1 of the 20 ways to spread three right answers, and 1 for the other direction.
  assert.ok(Math.abs(luckOf([{ before: [0, 0, 0], after: [1, 1, 1] }]) - 2 / 20) < 1e-9);
  // From 1 of 3 to 3 of 3 happens by luck in 3 of 15 ways: too often for one or two tasks, but not for three.
  assert.ok(Math.abs(luckOf(pairs(2, { before: [0, 0, 1], after: [1, 1, 1] })) - 2 * 0.2 ** 2) < 1e-9);
  assert.ok(luckOf(pairs(3, { before: [0, 0, 1], after: [1, 1, 1] })) < 0.05);
});

test('more attempts make smaller changes visible', () => {
  const once = smallestSureChange(pairs(40, { before: [0], after: [1] }));
  const often = smallestSureChange(pairs(40, { before: [0, 1, 0, 1, 1], after: [1, 1, 0, 1, 0] }));
  assert.ok(once > often, `${once} > ${often}`);
  assert.equal(smallestSureChange(pairs(40, { before: [1, 1], after: [1, 1] })), 0);
});

test('the flip rate is how often two attempts differ', () => {
  assert.equal(flipRate([[1], [0]]), null);
  assert.equal(
    flipRate([
      [1, 1],
      [0, 0],
    ]),
    0,
  );
  assert.equal(flipRate([[1, 0]]), 1);
  // Of the three pairs of attempts, two differ.
  assert.ok(Math.abs((flipRate([[1, 0, 1]]) ?? 0) - 2 / 3) < 1e-9);
});

const item = (passes: number[], group = 'find', seconds = 10): SheetItem => ({
  group,
  passes,
  shares: passes,
  costs: { seconds },
});

const sheet = (items: Record<string, SheetItem>, about: Record<string, string> = {}): ScoreSheet => ({ about, items });

test('a score sheet shows each group, everything together, and how much is luck', () => {
  const text = formatSheet(sheet({ a: item([1, 0]), b: item([1, 1]), c: item([0, 0], 'project') }));
  assert.match(text, /find +2 +75 %/u);
  assert.match(text, /project +1 +0 %/u);
  assert.match(text, /all +3 +50 %/u);
  assert.match(text, /end differently in 33 % of the cases/u);
  const costs = formatCosts(sheet({ a: item([1]), b: item([1], 'project', 20) }));
  assert.match(costs, /^PER TASK +find +project +all\nseconds +10\.0 +20\.0 +15\.0$/u);
});

test('a comparison names what changed, in the setup and in the tasks', () => {
  const names = ['a', 'b', 'c', 'd', 'e', 'f'];
  const before = sheet(
    { ...Object.fromEntries(names.map((name) => [name, item([0])])), old: item([1]) },
    { model: 'sonnet', program: 'one' },
  );
  const after = sheet(Object.fromEntries(names.map((name) => [name, item([1], 'find', 5)])), {
    model: 'sonnet',
    program: 'two',
  });
  const text = formatComparison(before, after);
  assert.match(text, /program: one → two/u);
  assert.doesNotMatch(text, /model: sonnet/u);
  assert.match(text, /Better, and more than luck/u);
  assert.match(text, /a \(0\/1 → 1\/1\)/u);
  assert.match(text, /1 tasks are only in one/u);
  assert.match(text, /seconds +10\.0 +5\.0 +-50 %/u);
  assert.match(formatComparison(before, before), /No clear difference/u);
});

test('without a model, nothing is luck, and the report does not speak of it', () => {
  const before: ScoreSheet = { ...sheet({ a: item([0]), b: item([1]) }), isExact: true };
  const after: ScoreSheet = { ...sheet({ a: item([1]), b: item([1]) }), isExact: true };
  const text = formatComparison(before, after);
  assert.match(text, /find +2 +50 % +100 % +\+50/u);
  assert.match(text, /no failure here is luck/u);
  assert.doesNotMatch(text, /can be luck|checks +luck/u);
  assert.match(formatComparison(before, sheet({ a: item([1]) })), /checks +luck/u);
});

test('tasks that were picked because they failed are not compared with the run that picked them', () => {
  const first = sheet({ a: item([0]) }, { eval: 'work', label: 'before' });
  const again = sheet({ a: item([0]) }, { eval: 'work', label: 'weak-before', [WEAK_IN]: 'work-before' });
  const after = sheet({ a: item([1]) }, { eval: 'work', label: 'weak-after', [WEAK_IN]: 'work-before' });
  assert.match(formatComparison(first, after), /NOT FAIR/u);
  assert.doesNotMatch(formatComparison(again, after), /NOT FAIR/u);
});

test('the version of the checks changes only with the eval that they belong to', async () => {
  const versions = await Promise.all((['work', 'harness', 'tools', 'privacy'] as const).map(checksVersion));
  assert.equal(new Set(versions).size, versions.length);
  assert.equal(await checksVersion('work'), versions[0]);
});

test('the options of the work evals have safe values', () => {
  const options = readWorkOptions([]);
  assert.equal(options.label, 'sonnet');
  assert.equal(options.planLimit, 0.9);
  assert.equal(options.repeat, 1);
  assert.equal(readWorkOptions(['--search=off']).search, null);
  assert.equal(readWorkOptions(['--model=qwen3.6:9b', '--provider=ollama']).label, 'qwen3.6-9b');
  assert.throws(() => readWorkOptions(['--label=../secrets']), /--label/u);
  assert.throws(() => readWorkOptions(['--places=9']), /--places/u);
  assert.throws(() => readWorkOptions(['--search=bing']), /--search/u);
});

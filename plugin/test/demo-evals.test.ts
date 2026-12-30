import assert from 'node:assert/strict';
import test from 'node:test';
import { nativeIds } from '../evals/demo/logseq.ts';
import { demoCases } from '../evals/demo/cases.ts';
import { score } from '../evals/demo/score.ts';

test('Demo includes handwritten contrasts and distinct generated queries with known targets', async () => {
  const { probes } = await demoCases();
  const pairs = probes.filter(({ group }) => group === 'generated pairs');
  assert.ok(pairs.length > 700);
  assert.equal(new Set(pairs.map(({ query }) => query)).size, pairs.length);
  assert.equal(probes.filter(({ id }) => id.startsWith('contrast-')).length, 48);
  assert.ok(probes.every(({ answers }) => answers.length && answers.every((options) => options.length)));
});

test('alternative answers count once and rank six is outside recall at five', () => {
  const probe = { id: 'test', query: 'test', group: 'test', answers: [['a', 'b'], ['c']] };
  const result = score(probe, ['x', 'b', 'a', 'y', 'z', 'c']);
  assert.deepEqual(result.passes, [0]);
  assert.deepEqual(result.shares, [0.5]);
  assert.deepEqual(result.costs, { 'top 5': 1, 'top 10': 1, 'recall 10': 1, 'reciprocal rank': 0.5, 'all found': 1 });
  assert.deepEqual(score(probe, []).costs, {
    'top 5': 0,
    'top 10': 0,
    'recall 10': 0,
    'reciprocal rank': 0,
    'all found': 0,
  });
  assert.deepEqual(score(probe, ['c']).passes, [1]);
});

test('top ten counts the tenth hit but excludes the eleventh and measures partial recall', () => {
  const probe = { id: 'test', query: 'test', group: 'test', answers: [['a'], ['b']] };
  const hits = [...Array.from({ length: 9 }, (_, i) => String(i)), 'a', 'b'];
  assert.equal(score(probe, hits).costs['top 10'], 1);
  assert.equal(score(probe, hits).costs['recall 10'], 0.5);
  assert.equal(score(probe, ['other', ...hits]).costs['top 10'], 0);
});

test('native search preserves Logseq order, ignores other blocks and counts each UUID once', () => {
  const rows = ['private', 'b', 'b', 'unrelated', 'a'].map((uuid) => ({ 'block/uuid': uuid }));
  assert.deepEqual(nativeIds(rows, new Set(['a', 'b'])), ['b', 'a']);
  assert.deepEqual(nativeIds([], new Set()), []);
  assert.throws(() => nativeIds([{}], new Set()), /UUID/u);
});

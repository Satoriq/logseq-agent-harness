import assert from 'node:assert/strict';
import test from 'node:test';
import { demoCases } from '../evals/demo/cases.ts';
import { hybridCases, publicBlocks } from '../evals/demo/hybrid-cases.ts';
import { bm25, fuse, nearest, normalize } from '../evals/demo/ranking.ts';
import { combinedIds } from '../evals/demo/lexical.ts';
import { score } from '../evals/demo/score.ts';

test('BM25 rewards frequency and length normalization and distinguishes codes', () => {
  const search = bm25(
    new Map([
      ['long', 'pump valve gasket with extra spare parts for the warehouse'],
      ['short', 'pump valve gasket'],
      ['twice', 'pump pump gasket'],
      ['other', 'ORC-710'],
      ['exact', 'ORC-71'],
    ]),
  );
  assert.deepEqual(search('pump'), ['twice', 'short', 'long']);
  assert.deepEqual(search('orc-71'), ['exact']);
  assert.deepEqual(search('notfound'), []);
});

test('fusion deduplicates each input, promotes agreement and handles a missing channel', () => {
  const rankings = [
    ['a', 'a', 'c'],
    ['b', 'c'],
  ];
  assert.deepEqual(fuse(rankings, 60), ['c', 'a', 'b']);
  assert.deepEqual(fuse(rankings.toReversed(), 60), ['c', 'a', 'b']);
  assert.deepEqual(fuse([[], ['b', 'a']], 10), ['b', 'a']);
  assert.deepEqual(fuse([[], []], 10), []);
});

test('a deep agreement can overtake a single first place as k increases', () => {
  const lists = ['a', 'b'].map((prefix) => [...Array.from({ length: 15 }, (_, i) => prefix + i), 'shared']);
  assert.equal(fuse(lists, 10)[0], 'a0');
  assert.equal(fuse(lists, 60)[0], 'shared');
});

test('vector cosine ranking and BM25 retrieve complementary evidence for two answers', () => {
  const words = bm25(
    new Map([
      ['id', 'ORC-71'],
      ['repair', 'grease the shaft'],
    ]),
  )('ORC-71');
  const vector = nearest(
    new Map([
      ['repair', normalize([1, 0])],
      ['id', normalize([2, 5])],
    ]),
    normalize([3, 0]),
  );
  assert.deepEqual(vector, ['repair', 'id']);
  assert.deepEqual(words, ['id']);
  const result = score(
    { id: 'mixed', group: 'two-block', query: 'ORC-71', answers: [['id'], ['repair']] },
    fuse([words, vector], 60),
  );
  assert.deepEqual(result.shares, [1]);
  assert.throws(() => normalize([0, 0]));
});

test('hybrid cases have unique questions, explicit targets and no hidden descendants', async () => {
  const { pages, probes } = await hybridCases();
  const ids = new Set(pages.flatMap((page) => publicBlocks(page.blocks)).map((block) => block.uuid));
  assert.equal(probes.length, 96);
  assert.equal(new Set(probes.map((p) => p.query)).size, probes.length);
  assert.equal(new Set(probes.map((p) => p.id)).size, probes.length);
  for (const probe of probes) {
    assert.equal(probe.answers.length, probe.group === 'two-block' ? 2 : 1);
    assert.ok(probe.answers.flat().every((id) => ids.has(id)));
  }
  const base = await demoCases();
  assert.ok(!base.pages.flatMap((page) => publicBlocks(page.blocks)).some((block) => block.key === 'private-brother'));
});

test('combined search keeps BM25F first and counts overlap against both quotas without refilling', () => {
  assert.deepEqual(combinedIds(['b', 'a', 'c'], ['a', 'd', 'e'], 2), ['b', 'a', 'd']);
  assert.deepEqual(combinedIds([], ['d', 'c'], 2), ['d', 'c']);
  assert.deepEqual(combinedIds(['b', 'a'], ['a', 'b'], 2), ['b', 'a']);
});

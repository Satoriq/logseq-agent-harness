import assert from 'node:assert/strict';
import test from 'node:test';
import { defaults, LexicalIndex } from '../src/engine/lexical/bm25.ts';

function document(id: number, body: string, parent = '') {
  return {
    id,
    uuid: String(id),
    fields: { body, parent, grandparent: '', ancestors: '', page: '', links: '', tags: '', children: '' },
  };
}

function search(query: string, body = defaults.body) {
  const index = new LexicalIndex();
  index.replace(1, [
    document(1, `euros ${'budget '.repeat(100)}water`),
    document(2, 'water '.repeat(8), 'euros'),
    document(3, 'euros '.repeat(8), 'water'),
    ...Array.from({ length: 10 }, (_, i) => document(i + 4, 'other')),
  ]);
  return index.search({ query, weights: { ...defaults, body }, limit: 10, offset: 0 }).map((hit) => hit.uuid);
}

test('both terms in a long body beat repetitions with the other term only in a parent', () => {
  assert.equal(search('water euros')[0], '1');
  assert.deepEqual(search('water water euros'), search('water euros'));
  assert.equal(search('water euros absent').at(-1), '1');
});

test('single-term frequency and disabled body scoring are preserved', () => {
  assert.equal(search('water')[0], '2');
  assert.deepEqual(search('water euros', 0), ['3', '2']);
});

test('fusion drops only weak lexical-only results after selection without refilling', async () => {
  const { filteredFusion } = await import('../evals/demo/lexical.ts');
  const words = [1, 2, 10, 3, 2.99, 1.5, 8].map((score, i) => ({
    uuid: String(i),
    score,
    heading: i === 0,
    phrase: i === 1,
  }));
  assert.deepEqual(filteredFusion(words, ['5'], 6), ['5', '0', '1', '2', '3']);
  assert.deepEqual(filteredFusion(words, [], 5), ['0', '1', '2', '3']);
});

test('cutoff ignores invisible scores and keeps each comparison on its own scale', async () => {
  const { weakWordIds } = await import('../src/engine/native-rag/lexical-cutoff.ts');
  const words = [
    { uuid: 'hidden', score: 100, lexicalQuery: 'a' },
    { uuid: 'first', score: 10, lexicalQuery: 'a' },
    { uuid: 'low', score: 2.99, lexicalQuery: 'a' },
    { uuid: 'other', score: 2, lexicalQuery: 'b' },
  ];
  assert.deepEqual([...weakWordIds(words, { lexical: ['first', 'low', 'other'], vectors: [] })], ['low']);
});

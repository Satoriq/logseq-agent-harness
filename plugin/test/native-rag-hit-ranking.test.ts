import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NO_EXACT_MATCHES, relatedHits } from '../src/engine/native-rag/hit-ranking.ts';
import { RAG_MIN_SCORE } from '../src/engine/native-rag/native-rag-constants.ts';

const hits = [
  { uuid: 'close', ordinal: 0, score: 0.6 },
  { uuid: 'loose', ordinal: 2, score: 0.4 },
  { uuid: 'unrelated', ordinal: 1, score: 0.2 },
];

test('automatic notes need a clear match; a requested search also gets loose ones', () => {
  assert.deepEqual(
    relatedHits(hits, NO_EXACT_MATCHES, RAG_MIN_SCORE.automatic).map((hit) => hit.uuid),
    ['close'],
  );
  assert.deepEqual(
    relatedHits(hits, NO_EXACT_MATCHES, RAG_MIN_SCORE.requested).map((hit) => hit.uuid),
    ['close', 'loose'],
  );
});

const withWords = (words: Record<string, number>) => ({ ...NO_EXACT_MATCHES, words: new Map(Object.entries(words)) });

test('a rare word decides between similar notes, but only among related ones', () => {
  const invoices = [
    { uuid: 'INV-3170', ordinal: 0, score: 0.61 },
    { uuid: 'INV-3107', ordinal: 2, score: 0.6 },
    { uuid: 'unrelated', ordinal: 1, score: 0.2 },
  ];
  const found = relatedHits(invoices, withWords({ 'INV-3107': 1, unrelated: 1, missing: 1 }), RAG_MIN_SCORE.requested);
  assert.deepEqual(
    found.map((hit) => hit.uuid),
    ['INV-3107', 'INV-3170'],
    'blocks without a related score stay out',
  );
  assert.equal(found[0]?.ordinal, 2, 'the exact match keeps its best fragment');
});

test('a shared word does not pass a note that fits clearly better by meaning', () => {
  const found = relatedHits(hits, withWords({ loose: 1 }), RAG_MIN_SCORE.requested);
  assert.deepEqual(
    found.map((hit) => hit.uuid),
    ['close', 'loose'],
  );
});

test('nothing related means no notes at all', () => {
  assert.deepEqual(relatedHits(hits, withWords({ unrelated: 1 }), 0.9), []);
});

test('full headings outrank other hits even below cutoff or outside vector candidates', () => {
  const found = relatedHits(
    hits,
    { words: new Map([['close', 1]]), headings: new Set(['unrelated', 'missing', 'close']) },
    0.45,
  );
  assert.deepEqual(
    found.map((hit) => hit.uuid),
    ['unrelated', 'missing', 'close'],
  );
  assert.ok(found.every((hit) => hit.ordinal === 0));
});

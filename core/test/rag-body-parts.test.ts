import assert from 'node:assert/strict';
import { test } from 'node:test';
import { splitBody } from '../src/rag/rag-chunker.ts';

test('the parts of a long block start and end with whole words, and overlap', () => {
  const words = Array.from({ length: 500 }, (_, index) => `word${index}`);
  const parts = splitBody(words.join(' '), 1_000);
  assert.ok(parts.length > 2);
  const known = new Set(words);
  for (const part of parts) for (const word of part.split(' ')) assert.ok(known.has(word), word);
  for (const [index, part] of parts.slice(1).entries()) {
    assert.ok(parts[index]?.includes(part.split(' ')[0] ?? ''), 'starts inside the part before it');
  }
});

test('parts keep their line breaks, and one endless word is still split', () => {
  const lines = Array.from({ length: 60 }, (_, index) => `Line ${index} of the list`).join('\n');
  for (const part of splitBody(lines, 400)) assert.match(part, /\n/u);
  const parts = splitBody('x'.repeat(2_500), 1_000);
  assert.ok(parts.length >= 3);
  assert.ok(parts.every((part) => part.length <= 1_000));
});

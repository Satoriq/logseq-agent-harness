import assert from 'node:assert/strict';
import { test } from 'node:test';
import { proposals, reviewMessages } from '../src/memory/review-memory.ts';
import { completionEvent } from '../src/providers/codex-cli-provider/complete.ts';

test('review rejects unsupported quotes, extra operations, duplicates and invalid batches', () => {
  const messages = ['I prefer tea'];
  const valid = { text: 'Prefers tea', topic: 'Drinks', quote: 'prefer tea' };
  assert.deepEqual(proposals('[]', messages), []);
  assert.deepEqual(proposals(JSON.stringify([valid]), messages), [{ text: valid.text, topic: valid.topic }]);
  for (const item of [
    valid,
    { ...valid, quote: 'coffee' },
    { ...valid, replaces: 'id' },
    { ...valid, text: 'one\ntwo' },
    null,
  ]) {
    assert.throws(() => proposals(JSON.stringify([valid, item]), messages));
  }
  assert.throws(() => proposals('not json', messages));
});

test('generated requests, note answers, files and prior reviews never enter review text', () => {
  const msg = {
    id: 'a',
    ts: 1,
    role: 'user' as const,
    parts: [
      { type: 'text' as const, text: 'typed' },
      { type: 'file' as const, name: 'x', text: 'secret' },
    ],
  };
  assert.deepEqual(
    reviewMessages([
      msg,
      { ...msg, meta: { display: 'generated' } },
      { ...msg, meta: { mode: 'worker' } },
      { ...msg, role: 'assistant' },
      { ...msg, parts: [{ type: 'text', text: '/review-memory' }] },
    ]),
    ['typed'],
  );
});

test('Codex review rejects tool events even when they start before an answer', () => {
  for (const type of ['command_execution', 'mcp_tool_call', 'web_search', 'unknown']) {
    assert.throws(() => completionEvent(JSON.stringify({ type: 'item.started', item: { type } })));
  }
  assert.equal(
    completionEvent(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: '[]' } })),
    '[]',
  );
});

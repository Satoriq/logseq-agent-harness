import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OrchestratorAiRelay } from '../src/app/orchestrator-ai-relay.ts';

const A = '00000000-0000-4000-8000-00000000000A';
const B = '00000000-0000-4000-8000-00000000000b';
const settle = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test('only @ai blocks are reported, by id, once you have left them', async () => {
  const sent: string[][] = [];
  const texts: string[] = [];
  let editing: string | null = B;
  const relay = new OrchestratorAiRelay({
    send: async (notes) => {
      sent.push(notes.map((note) => note.uuid));
      texts.push(...notes.map((note) => note.text));
    },
    editingBlock: async () => editing,
    quietMs: 10,
  });
  relay.noteChanged([
    { uuid: A, text: '@ai what is due today?' },
    { uuid: B, text: 'still typing @ai wha' },
    { uuid: 'c', text: 'no mention, email@ai.com' },
  ]);
  await settle(30);
  assert.deepEqual(sent, [[A.toLowerCase()]], 'the block being edited waits');
  editing = null;
  await settle(30);
  assert.deepEqual(sent, [[A.toLowerCase()], [B.toLowerCase()]]);
  assert.deepEqual(
    texts,
    ['@ai what is due today?', 'still typing @ai wha'],
    "the text goes along for the panel's own note search",
  );
  relay.stop();
  relay.noteChanged([{ uuid: A, text: '@ai again' }]);
  await settle(30);
  assert.equal(sent.length, 2, 'nothing after stop');
});

test('a failed send is reported and does not stop later ones', async () => {
  const errors: unknown[] = [];
  let calls = 0;
  const relay = new OrchestratorAiRelay({
    send: async () => {
      calls += 1;
      if (calls === 1) throw new Error('Orchestrator offline');
    },
    editingBlock: async () => null,
    quietMs: 5,
    onError: (error) => errors.push(error),
  });
  relay.noteChanged([{ uuid: A, text: '@ai one' }]);
  await settle(20);
  relay.noteChanged([{ uuid: B, text: '@ai two' }]);
  await settle(20);
  assert.equal(calls, 2);
  assert.match(String(errors[0]), /offline/);
  relay.stop();
});

test('id-only events resolve locally after editing, and a graph switch discards pending ids', async () => {
  const sent: string[] = [];
  const relay = new OrchestratorAiRelay({
    quietMs: 5,
    editingBlock: async () => null,
    readText: async (uuid) => (uuid === B ? '@ai help' : 'ordinary note'),
    send: async (notes) => {
      sent.push(...notes.map((note) => note.uuid));
    },
  });
  relay.noteChanged([{ uuid: A }, { uuid: B }]);
  await settle(25);
  assert.deepEqual(sent, [B]);
  relay.noteChanged([{ uuid: B }]);
  relay.clear();
  await settle(25);
  assert.deepEqual(sent, [B]);
  relay.stop();
});

test('leaving a block starts promptly and further edits invalidate the running request immediately', async () => {
  let editing: string | null = B;
  const sent: string[] = [];
  const edits: string[] = [];
  const relay = new OrchestratorAiRelay({
    editingBlock: async () => editing,
    send: async ([note]) => {
      if (note) sent.push(note.text);
    },
    checkEdits: async (ids) => {
      edits.push(...ids);
    },
  });
  relay.noteChanged([{ uuid: B, text: '@ai one' }]);
  await settle(140);
  assert.deepEqual(sent, []);
  editing = A;
  await settle(150);
  assert.deepEqual(sent, ['@ai one']);
  editing = B;
  relay.noteChanged([{ uuid: B, text: '@ai two' }]);
  assert.deepEqual(edits, [B]);
  relay.noteChanged([{ uuid: B, text: 'removed' }]);
  editing = null;
  await settle(150);
  relay.stop();
  assert.deepEqual(sent, ['@ai one']);
});

test('focused @ai uses 500 ms from the last edit, or 100 ms after text', async () => {
  const sent: string[] = [];
  const relay = new OrchestratorAiRelay({
    editingBlock: async () => B,
    send: async (notes) => {
      sent.push(...notes.map((n) => n.text));
    },
  });
  relay.noteChanged([{ uuid: B, text: '@ai old' }]);
  await settle(230);
  relay.noteChanged([{ uuid: B, text: '@ai new' }]);
  await settle(335);
  assert.deepEqual(sent, []);
  await settle(260);
  assert.deepEqual(sent, ['@ai new']);
  relay.noteChanged([{ uuid: B, text: 'hello @ai' }]);
  await settle(200);
  relay.stop();
  assert.deepEqual(sent, ['@ai new', 'hello @ai']);
});

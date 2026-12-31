import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AuditLog } from '../src/observability/audit-log/index.ts';
import { ChatStore } from '../src/chats/chat-store/index.ts';
import { TurnRunner } from '../src/chats/turn-runner/index.ts';
import { HttpError } from '../src/http/http-error.ts';
import { parseClientRetrieved } from '../src/http/chat-request-parsers.ts';
import type { Provider } from '../src/providers/provider-types.ts';
import type { NoteSources } from '../src/rag/note-sources.ts';

const UUID_A = '00000000-0000-4000-8000-0000000000a1';

test('the panel may send only validated block references as retrieved sources', () => {
  assert.equal(parseClientRetrieved({}), undefined);
  assert.deepEqual(parseClientRetrieved({ retrieved: [] }), []);
  assert.deepEqual(parseClientRetrieved({ retrieved: [{ uuid: UUID_A.toUpperCase(), ordinal: 2 }] }), [
    { uuid: UUID_A, ordinal: 2 },
  ]);
  const everything = Array.from({ length: 350 }, () => ({ uuid: UUID_A, ordinal: 0 }));
  assert.equal(parseClientRetrieved({ retrieved: everything })?.length, 350);
  for (const retrieved of [
    'not a list',
    [{ uuid: 'not-a-uuid', ordinal: 0 }],
    [{ uuid: UUID_A, ordinal: -1 }],
    [{ uuid: UUID_A, ordinal: 1.5 }],
    [{ uuid: UUID_A, text: 'note text is never accepted here' }],
  ]) {
    assert.throws(() => parseClientRetrieved({ retrieved }), HttpError);
  }
});

test("a turn renders only the sources the panel found, in the model's own privacy view", async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lsai-client-retrieval-'));
  const store = new ChatStore(dir);
  const chat = await store.create('native index');
  let mainContext = '';
  const rendered: Array<{ refs: { uuid: string; ordinal: number }[]; locality: string }> = [];
  const provider: Provider = {
    id: 'claude',
    label: 'Claude',
    locality: 'cloud',
    models: async () => [{ id: 'haiku', label: 'Haiku', efforts: ['auto'] }],
    runTurn: async (request) => {
      mainContext = request.retrievalContext ?? '';
      request.emit({ type: 'text.delta', text: 'Answer.' });
      return { stopReason: 'end' };
    },
  };
  const notes: Pick<NoteSources, 'render'> = {
    render: async (refs, { locality }) => {
      rendered.push({ refs: [...refs], locality });
      return {
        text: '<retrieved_notes>LIVE NOTE RENDERED BY THE ORCHESTRATOR</retrieved_notes>',
        sources: [{ uuid: UUID_A, label: 'Project' }],
        sentUuidsBySource: [[UUID_A]],
        sentUuids: [UUID_A],
      };
    },
  };
  const turns = new TurnRunner({
    store,
    providers: [provider],
    audit: new AuditLog(join(dir, 'audit.jsonl')),
    epoch: 'client-retrieval',
    notes,
  });
  const started = await turns.start(chat.id, {
    text: 'When is the launch?',
    providerId: 'claude',
    model: 'haiku',
    effort: 'auto',
    contextUuids: [],
    retrieved: [{ uuid: UUID_A, ordinal: 1 }],
  });
  await started.done;
  assert.deepEqual(rendered, [{ refs: [{ uuid: UUID_A, ordinal: 1 }], locality: 'cloud' }]);
  assert.equal(mainContext, '<retrieved_notes>LIVE NOTE RENDERED BY THE ORCHESTRATOR</retrieved_notes>');
  const stored = await store.messages(chat.id);
  assert.deepEqual(stored.at(-2)?.meta?.ragSources, [{ uuid: UUID_A, label: 'Project' }]);
});

test('a denied passage and its citation stay out of provider input and chat history while automatic memory remains eligible', async () => {
  const { ContentReview } = await import('../src/approvals/content-review/index.ts');
  const { allowsAutomaticMemory } = await import('../src/memory/memory-saving/index.ts');
  const dir = await mkdtemp(join(tmpdir(), 'lsai-private-retrieval-'));
  const store = new ChatStore(dir);
  const chat = await store.create('review');
  const other = '00000000-0000-4000-8000-0000000000a2';
  let input = '';
  const provider: Provider = {
    id: 'claude',
    label: 'test',
    locality: 'cloud',
    models: async () => [{ id: 'haiku', label: 'test', efforts: ['auto'] }],
    runTurn: async (request) => {
      input = JSON.stringify({ notes: request.retrievalContext, messages: request.messages });
      request.emit({ type: 'text.delta', text: 'Done' });
      return { stopReason: 'end' };
    },
  };
  const turns = new TurnRunner({
    store,
    providers: [provider],
    epoch: 'test',
    audit: new AuditLog(join(dir, 'audit.jsonl')),
    review: new ContentReview({ words: async () => ['ReviewCanary801'] }),
    notes: {
      render: async () => ({
        text: `[1] Timeline [id:${UUID_A}]\nBlock: public deadline\n\n[2] ReviewCanary801 [id:${other}]\nBlock: ReviewCanary801`,
        sources: [
          { uuid: UUID_A, label: 'Timeline' },
          { uuid: other, label: 'ReviewCanary801' },
        ],
        sentUuids: [UUID_A, other],
        sentUuidsBySource: [[UUID_A], [other]],
      }),
    },
  });
  const turn = await turns.start(chat.id, {
    text: 'When?',
    providerId: 'claude',
    model: 'haiku',
    effort: 'auto',
    contextUuids: [],
    retrieved: [UUID_A, other].map((uuid) => ({ uuid, ordinal: 0 })),
  });
  await turn.done;
  const messages = await store.messages(chat.id);
  const events = await store.activities(chat.id);
  assert.match(input, /public deadline/);
  assert.doesNotMatch(input + JSON.stringify({ messages, events }), /ReviewCanary801/);
  assert.deepEqual(messages.at(-2)?.meta?.ragSources, []);
  assert.equal(allowsAutomaticMemory(messages, events, messages.at(-2)!.meta!.turnId!), true);
});

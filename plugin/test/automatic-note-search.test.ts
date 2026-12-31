import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALL_NOTES, scopedQuestion } from '../../core/src/tools/search-scope.ts';
import { OrchestratorNoteSearch } from '../src/app/orchestrator-note-search.ts';
import type { NoteIndex } from '../src/app/browser-local/note-index.ts';
import { needsRag } from '../src/engine/automatic-note-search.ts';
import { OrchestratorClient } from '../src/transport/orchestrator-client/index.ts';

test('browser-local commands and acknowledgements skip automatic matches', () => {
  for (const text of [
    'Creates projects and pages for it',
    'Create a project',
    'Do it',
    'Thanks!',
    'Hello?',
    'Summarize this',
    'Looks good',
  ]) {
    assert.equal(needsRag(text), false, text);
  }
});

test('browser-local questions, explicit lookups and scoped searches still use the index', () => {
  for (const text of [
    'What color are apples?',
    'Explain photosynthesis',
    'Launch date?',
    'What did we decide',
    'Коли зустріч?',
    'Find launch notes',
    'Create a plan from my notes',
    scopedQuestion('launch', { ...ALL_NOTES, source: 'tasks' }),
  ]) {
    assert.equal(needsRag(text), true, text);
  }
});

test('Orchestrator previews and sends sync privacy without searching, even for scoped questions', async () => {
  const calls: string[] = [];
  const refs = [{ uuid: '00000000-0000-4000-8000-0000000000a1', ordinal: 0 }];
  const index = {
    async forActiveGraph() {
      calls.push('index');
      return {
        rag: {
          hasIndex: async () => true,
          searchRefs: async (query: string, options: { purpose: string }) => {
            calls.push(`${options.purpose}: ${query}`);
            return refs;
          },
        },
      };
    },
  } as unknown as NoteIndex;
  const search = new OrchestratorNoteSearch(index, async () => {
    calls.push('privacy');
  });
  const client = new OrchestratorClient({
    baseUrl: 'http://127.0.0.1:47615',
    token: 'test-token',
    prepareSend: search.prepareSend,
    fetchImpl: async (url, init) => {
      calls.push(new URL(String(url)).pathname);
      assert.equal(JSON.parse(String(init?.body)).retrieved, undefined);
      return Response.json({});
    },
  });
  const input = {
    text: 'Creates projects and pages for it',
    provider: 'claude',
    model: 'haiku',
    effort: 'auto',
    context: {},
  } as const;
  await client.send('chat', input);
  await client.preview(null, { ...input, text: 'What projects are open?' });
  await client.send('chat', { ...input, text: scopedQuestion('Find launch tasks', { ...ALL_NOTES, source: 'tasks' }) });
  assert.deepEqual(calls, [
    'privacy',
    '/v1/chats/chat/messages',
    'privacy',
    '/v1/preview',
    'privacy',
    '/v1/chats/chat/messages',
  ]);

  search.showsGraph = async () => true;
  assert.deepEqual(await search.search({ query: 'launch', locality: 'cloud', graph: 'AI Sandbox' }), refs);
  assert.deepEqual(calls.slice(-2), ['index', 'requested: launch']);
});

test('Orchestrator send still stops when privacy sync fails', async () => {
  const search = new OrchestratorNoteSearch({} as NoteIndex, async () => {
    throw new Error('sync failed');
  });
  await assert.rejects(
    search.prepareSend({ text: 'Hello', provider: 'claude', model: 'haiku', effort: 'auto', context: {} }),
    /Not sent: .*privacy lists.*sync failed/,
  );
});

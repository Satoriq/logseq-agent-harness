import assert from 'node:assert/strict';
import { test } from 'node:test';
import { APPS_CHAT_ID, OrchestratorChannels, INBOX_CHAT_ID } from '../src/app/orchestrator-channels.ts';
import { answerPanelRequest } from '../src/chat/panel-requests/index.ts';
import type { OrchestratorEvent } from '../src/contracts/plugin-contracts.ts';

const ID = '00000000-0000-4000-8000-0000000000c1';
const PAGE = '00000000-0000-4000-8000-000000000197';
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
const event = (type: string, data: Record<string, unknown>, ago = 0, seq = 1): OrchestratorEvent => ({
  seq,
  epoch: 'e',
  type,
  ts: Date.now() - ago,
  data,
});

type ConnectionState = { state: 'live' };
type ChannelSubscriber = {
  onEvent: (event: OrchestratorEvent) => void;
  onState: (state: ConnectionState) => void;
};

function fakeOrchestrator() {
  const streams = new Map<string, (event: OrchestratorEvent) => void>();
  const states = new Map<string, (state: ConnectionState) => void>();
  const searches: unknown[] = [];
  const actions: unknown[] = [];
  let stopped = 0;
  return {
    streams,
    states,
    searches,
    actions,
    stopped: () => stopped,
    subscribe(chatId: string, _after: number, { onEvent, onState }: ChannelSubscriber) {
      streams.set(chatId, onEvent);
      states.set(chatId, onState);
      return () => void stopped++;
    },
    async completeNoteSearch(id: string, result: unknown) {
      searches.push({ id, result });
      return { ok: true };
    },
    async completeEditorAction(id: string, ok: boolean, message?: string) {
      actions.push({ id, ok, ...(message ? { message } : {}) });
      return { ok: true };
    },
  };
}

test('Connected apps and the Inbox are followed: cards reach the panel, fresh ones open it', async () => {
  const orchestrator = fakeOrchestrator();
  const shown: string[] = [];
  let inbox = 0;
  let opened = 0;
  let connected = 0;
  const channels = new OrchestratorChannels({
    orchestrator: () => orchestrator as never,
    panel: () => ({
      appEvent: (e) => void shown.push(e.type),
      inboxChanged: async () => void inbox++,
      jobsChanged: async () => undefined,
    }),
    open: () => void opened++,
    connected: () => void connected++,
    requests: {},
  });
  channels.start();
  orchestrator.states.get(INBOX_CHAT_ID)?.({ state: 'live' });
  assert.equal(connected, 1, 'an Orchestrator that just started gets the privacy lists at once');
  assert.deepEqual(
    [...orchestrator.streams.keys()].sort(),
    [APPS_CHAT_ID, INBOX_CHAT_ID].sort(),
    'following them is what tells the Orchestrator a card can be seen',
  );
  orchestrator.streams.get(APPS_CHAT_ID)?.(event('approval.request', { id: 'x', auto: false }, 60_000));
  assert.equal(opened, 0, 'a replayed old card does not pop the panel open');
  orchestrator.streams.get(APPS_CHAT_ID)?.(event('approval.request', { id: 'y', auto: false }));
  orchestrator.streams.get(APPS_CHAT_ID)?.(event('turn.text', { text: 'ignored' }));
  assert.deepEqual(shown, ['approval.request', 'approval.request']);
  assert.equal(opened, 1);
  orchestrator.streams.get(INBOX_CHAT_ID)?.(event('inbox.changed', { state: 'draft' }));
  await settle();
  assert.equal(inbox, 1);
  assert.equal(opened, 2, 'a new @ai draft opens the panel');
  const later: string[] = [];
  channels.replayTo({ appEvent: (e) => void later.push(String(e.data.id)), inboxChanged: async () => undefined });
  assert.deepEqual(later, ['x', 'y'], 'a panel opened later still gets the cards');
  channels.start();
  assert.equal(orchestrator.stopped(), 2, 'a new connection closes the old streams');
});

test("a connected app searches this window's index and renames through it; another graph stays silent", async () => {
  const orchestrator = fakeOrchestrator();
  const renamed: string[] = [];
  let graph = 'AI Sandbox';
  const channels = new OrchestratorChannels({
    orchestrator: () => orchestrator as never,
    panel: () => null,
    open: () => undefined,
    requests: {
      showsGraph: async (name) => name === graph,
      searchNotes: async ({ query, locality }) =>
        query === 'apples' && locality === 'cloud' ? [{ uuid: PAGE, ordinal: 0 }] : [],
      renamePage: async (oldTitle, newTitle) => void renamed.push(`${oldTitle}→${newTitle}`),
    },
  });
  channels.start();
  const apps = orchestrator.streams.get(APPS_CHAT_ID)!;
  apps(event('notes.search', { id: ID, query: 'apples', locality: 'cloud', graph: 'AI Sandbox' }));
  apps(event('editor.rename_page', { id: ID, oldTitle: 'Old', newTitle: 'New', pageUuid: PAGE, graph: 'AI Sandbox' }));
  await settle();
  assert.deepEqual(orchestrator.searches, [{ id: ID, result: { refs: [{ uuid: PAGE, ordinal: 0 }] } }]);
  assert.deepEqual(renamed, ['Old→New']);
  assert.deepEqual(orchestrator.actions, [{ id: ID, ok: true }]);

  graph = 'Demo';
  apps(event('notes.search', { id: ID, query: 'apples', locality: 'cloud', graph: 'AI Sandbox' }));
  apps(event('editor.rename_page', { id: ID, oldTitle: 'Old', newTitle: 'New', pageUuid: PAGE, graph: 'AI Sandbox' }));
  apps(event('notes.search', { id: ID, query: 'apples', locality: 'cloud', graph: 'AI Sandbox' }, 60_000));
  await settle();
  assert.equal(
    orchestrator.searches.length,
    1,
    'a window showing another graph leaves the answer to the one that shows it',
  );
  assert.equal(renamed.length, 1);
});

test('a request is answered with the reason when this window cannot do it', async () => {
  const orchestrator = fakeOrchestrator();
  const deps = {
    orchestrator,
    showsGraph: async () => true,
    searchNotes: async () => {
      throw new Error('This graph has no note index yet.');
    },
    renamePage: async () => {
      throw new Error('The page changed while its rename card was open.');
    },
  };
  assert.equal(
    answerPanelRequest(event('notes.search', { id: ID, query: 'x', locality: 'local', graph: 'G' }), deps),
    true,
  );
  assert.equal(
    answerPanelRequest(event('editor.rename_page', { id: ID, oldTitle: 'A', newTitle: 'B', pageUuid: PAGE }), deps),
    true,
    'an older Orchestrator sends no graph',
  );
  assert.equal(answerPanelRequest(event('notes.search', { id: 'not-a-uuid', query: 'x', graph: 'G' }), deps), true);
  assert.equal(answerPanelRequest(event('turn.text', {}), deps), false);
  await settle();
  assert.deepEqual(orchestrator.searches, [{ id: ID, result: { error: 'This graph has no note index yet.' } }]);
  assert.deepEqual(orchestrator.actions, [
    { id: ID, ok: false, message: 'The page changed while its rename card was open.' },
  ]);
});

test('an automatic search keeps its purpose, and a panel with no note index (the app) leaves it to Logseq', async () => {
  const orchestrator = fakeOrchestrator();
  const purposes: (string | undefined)[] = [];
  const deps = {
    orchestrator,
    showsGraph: async () => true,
    searchNotes: async ({ purpose }: { purpose?: string }) => {
      purposes.push(purpose);
      return [{ uuid: PAGE, ordinal: 0 }];
    },
  };
  answerPanelRequest(event('notes.search', { id: ID, query: 'x', graph: 'G', purpose: 'automatic' }), deps);
  answerPanelRequest(event('notes.search', { id: ID, query: 'x', graph: 'G' }), deps);
  await settle();
  assert.deepEqual(
    purposes,
    ['automatic', undefined],
    "a model's call has no purpose: the index treats it as requested",
  );

  const app = fakeOrchestrator();
  answerPanelRequest(event('notes.search', { id: ID, query: 'x', graph: 'G' }), {
    orchestrator: app,
    showsGraph: deps.showsGraph,
  });
  await settle();
  assert.deepEqual(app.searches, [], 'no "cannot search" answer to race the plugin in Logseq');
});

test('the Orchestrator learns which block has the cursor, only from the window with its graph', async () => {
  const ask = async (editing: string | boolean, showsGraph = true): Promise<unknown[]> => {
    const orchestrator = fakeOrchestrator();
    const request = event('editor.editing', { id: ID, graph: 'mine' });
    const isRequest = answerPanelRequest(request, {
      orchestrator,
      showsGraph: async () => showsGraph,
      editingBlock: async () => editing,
    });
    assert.equal(isRequest, true);
    await settle();
    return orchestrator.actions;
  };

  assert.deepEqual(await ask(PAGE), [{ id: ID, ok: true, message: PAGE }]);
  assert.deepEqual(await ask(false), [{ id: ID, ok: true }]);
  assert.deepEqual(await ask(PAGE, false), [], 'another graph says nothing');
});

test('a change to a job reaches the open panel and the part that reports notes', () => {
  const orchestrator = fakeOrchestrator();
  const heard: string[] = [];
  const channels = new OrchestratorChannels({
    orchestrator: () => orchestrator as never,
    panel: () => ({
      appEvent: () => undefined,
      inboxChanged: async () => void heard.push('inbox'),
      jobsChanged: async () => void heard.push('panel'),
    }),
    open: () => void heard.push('open'),
    jobs: () => void heard.push('notes'),
    requests: {},
  });
  channels.start();
  orchestrator.streams.get(INBOX_CHAT_ID)?.(event('jobs.changed', { id: ID }));
  assert.deepEqual(heard, ['notes', 'panel'], 'and it opens nothing by itself');
  channels.stop();
});

test('a chat that a banned word kept out of Logseq gives one warning, and a replayed event none', () => {
  const orchestrator = fakeOrchestrator();
  const warnings: string[] = [];
  const channels = new OrchestratorChannels({
    ...{ orchestrator: () => orchestrator as never, panel: () => null, open: () => undefined, requests: {} as never },
    warn: (message) => void warnings.push(message),
  });
  channels.start();
  const send = orchestrator.streams.get(INBOX_CHAT_ID);
  send?.(event('memory.chat_not_saved', { count: 1, removed: 0, title: 'Plans' }, 60_000));
  assert.deepEqual(warnings, []);
  send?.(event('memory.chat_not_saved', { count: 1, removed: 1, title: 'Plans' }));
  send?.(event('memory.chat_not_saved', { count: 3, removed: 2 }));
  assert.match(warnings[0] ?? '', /The chat "Plans" was not saved.*banned word.*copy was deleted/);
  assert.match(warnings[1] ?? '', /3 chats were not saved.*copies deleted: 2/);
});

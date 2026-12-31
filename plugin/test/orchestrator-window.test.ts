import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WindowReply } from '../../core/src/contracts/orchestrator-window.ts';
import { OrchestratorWindow, readWindowId } from '../src/app/orchestrator-window.ts';
import type { OrchestratorWindowRequest } from '../src/app/orchestrator-window.ts';
import { OrchestratorClient } from '../src/transport/orchestrator-client/index.ts';

const ID = '11111111-1111-4111-8111-111111111111';
const HERE: WindowReply = { isConnected: true, graph: 'Demo' };
const ELSEWHERE: WindowReply = { isConnected: false, graph: 'Notes' };

/** An Orchestrator that answers `reply` when a window asks whether it is the one. */
function windowOf(reply: WindowReply | null | Error) {
  const orchestrator = { reply };
  const asked: OrchestratorWindowRequest[] = [];
  const changes: (string | null)[] = [];
  const window = new OrchestratorWindow({
    id: ID,
    ask: async (request) => {
      asked.push(request);
      if (orchestrator.reply instanceof Error) throw orchestrator.reply;
      return orchestrator.reply;
    },
  });
  window.onChange(() => changes.push(window.other?.graph ?? null));
  return { window, orchestrator, asked, changes };
}

function clientOf(window: OrchestratorWindow, status = 200) {
  const sent: string[] = [];
  const client = new OrchestratorClient({
    baseUrl: 'http://127.0.0.1:47615',
    token: 'fixture',
    window,
    fetchImpl: async (url) => {
      sent.push(String(url).replace('http://127.0.0.1:47615', ''));
      return new Response(JSON.stringify(status === 200 ? { chats: [] } : { error: 'moved' }), { status });
    },
  });
  return { client, sent };
}

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  } as unknown as Storage;
}

test('a window keeps its id when it reloads, and works without storage', () => {
  const storage = memoryStorage();
  const id = readWindowId(() => storage);
  assert.match(id, /^[0-9a-f-]{36}$/);
  assert.equal(
    readWindowId(() => storage),
    id,
  );
  assert.notEqual(readWindowId(memoryStorage), id);
  assert.match(
    readWindowId(() => {
      throw new Error('blocked');
    }),
    /^[0-9a-f-]{36}$/,
  );
});

test('the first request connects the window, and every request says which window it comes from', async () => {
  const { window, asked } = windowOf(HERE);
  const { client, sent } = clientOf(window);
  await Promise.all([client.chats(), client.chats()]);
  await client.chats();
  assert.deepEqual(asked, [{ take: false }], 'asked once');
  assert.deepEqual(new Set(sent), new Set([`/v1/chats?window=${ID}`]));
});

test('a window without the Orchestrator sends nothing to it', async () => {
  const { window, changes } = windowOf(ELSEWHERE);
  const { client, sent } = clientOf(window);
  await assert.rejects(client.chats(), /works with the Logseq window that shows "Notes"/);
  assert.deepEqual([sent, changes], [[], ['Notes']]);
});

test('when the user moves the Orchestrator away, the refused window notices at once', async () => {
  const { window, orchestrator, changes } = windowOf(HERE);
  await clientOf(window).client.chats();
  orchestrator.reply = ELSEWHERE;
  await assert.rejects(clientOf(window, 423).client.chats(), /moved/);
  await window.check();
  assert.deepEqual([window.other, changes], [{ graph: 'Notes' }, ['Notes']]);

  orchestrator.reply = HERE;
  await window.take('new-token');
  assert.deepEqual([window.other, changes], [null, ['Notes', null]]);
});

test('an answer from before the user took the Orchestrator does not undo it', async () => {
  const answers: ((reply: WindowReply) => void)[] = [];
  const window = new OrchestratorWindow({ id: ID, ask: () => new Promise((resolve) => answers.push(resolve)) });
  const checked = window.check();
  const taken = window.take();
  answers[1]?.(HERE);
  await taken;
  answers[0]?.(ELSEWHERE);
  await checked;
  assert.equal(window.other, null);
});

test('the user can give the Orchestrator to another open window, or choose this one from the list', async () => {
  const windows = [{ id: 'other', graph: 'Notes', isConnected: true }];
  const { window, orchestrator, asked } = windowOf({ ...ELSEWHERE, windows });
  await window.moveTo('other');
  assert.deepEqual([window.other, window.windows], [{ graph: 'Notes' }, windows]);
  orchestrator.reply = HERE;
  await window.moveTo(ID);
  assert.equal(window.other, null);
  assert.deepEqual(asked, [
    { take: false, moveTo: 'other' },
    { take: true, token: undefined },
  ]);
});

test('the window sends its lists whenever the Orchestrator waits for them, also after a sync that failed', async () => {
  const { window, orchestrator } = windowOf({ ...HERE, needsLists: true });
  let syncs = 0;
  window.onListsNeeded(() => syncs++);
  await window.ready();
  await window.check();
  assert.equal(syncs, 2);

  orchestrator.reply = HERE;
  await window.check();
  orchestrator.reply = { ...ELSEWHERE, needsLists: true };
  await window.check();
  assert.equal(syncs, 2, 'not once they are there, and never from a window without the Orchestrator');
});

test('an older Orchestrator answers every window, and one that is off changes nothing', async () => {
  const older = windowOf(null);
  await older.window.ready();
  assert.equal(older.window.other, null);

  const { window, orchestrator, asked } = windowOf(new Error('offline'));
  await window.ready();
  await window.ready();
  assert.equal(asked.length, 2, 'it asks again until the Orchestrator answers');
  await assert.rejects(window.take(), /offline/, 'the user hears why the click did nothing');
  orchestrator.reply = ELSEWHERE;
  await assert.rejects(window.ready(), /works with/);
  orchestrator.reply = new Error('offline');
  await window.check();
  assert.deepEqual(window.other, { graph: 'Notes' });
});

import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { after, before, test } from 'node:test';
import { createRuntime } from '../src/application/orchestrator-runtime/index.ts';
import type { Runtime } from '../src/application/orchestrator-runtime/index.ts';
import {
  dataPaths,
  defaultConfig,
  ensureDataDirs,
  mergeConfig,
} from '../src/configuration/orchestrator-configuration/index.ts';
import { ConnectedWindow } from '../src/configuration/connected-window/index.ts';
import { GraphReader } from '../src/graph/graph-reader/index.ts';
import { shutdown } from '../src/http/orchestrator-http-server/index.ts';
import { Policy } from '../src/policy/privacy-policy/index.ts';
import { loadOrCreateTokens } from '../src/security/token-authentication/index.ts';
import type { Tokens } from '../src/security/token-authentication/index.ts';
import { GraphGuard, readTools } from '../src/tools/graph-read-tools.ts';
import { LogseqCli } from '../src/tools/logseq-cli/index.ts';
import { FakeLogseq } from './fixtures/fake-graph.ts';

const DEMO_WINDOW = '11111111-1111-4111-8111-111111111111';
const OTHER_WINDOW = '22222222-2222-4222-8222-222222222222';
const DEMO = { graph: 'Demo', root: '/second' };
const NOTES = { graph: 'Notes', root: null };
const LATER_MS = 60_000;

const windowFile = async (): Promise<string> => join(await mkdtemp(join(tmpdir(), 'lsai-window-')), 'window.json');

/** A request that stays open until it is closed. */
function openRequest(headersSent = false): ServerResponse & { isDestroyed: boolean } {
  const response = Object.assign(new EventEmitter(), {
    headersSent,
    isDestroyed: false,
    destroy(): void {
      response.isDestroyed = true;
      response.emit('close');
    },
  });
  return response as unknown as ServerResponse & { isDestroyed: boolean };
}

test('the first window gets the Orchestrator, and only the user moves it to another one', async () => {
  const window = await ConnectedWindow.open(await windowFile());
  assert.equal(window.answers(OTHER_WINDOW), true, 'before that it answers every window');
  assert.equal(await window.offer(DEMO_WINDOW, DEMO, false), true);
  assert.equal(await window.offer(OTHER_WINDOW, NOTES, false), false);
  assert.deepEqual([window.answers(DEMO_WINDOW), window.answers(OTHER_WINDOW)], [true, false]);
  assert.equal(window.answers(undefined), false, 'a plugin from before the ids cannot be told apart, so it waits too');

  assert.equal(await window.offer(OTHER_WINDOW, NOTES, true), true);
  assert.deepEqual([window.answers(DEMO_WINDOW), window.answers(OTHER_WINDOW)], [false, true]);
});

test('a restarted Orchestrator comes back to the window and graph it had', async () => {
  const file = await windowFile();
  const window = await ConnectedWindow.open(file);
  await window.connect(DEMO_WINDOW, NOTES);
  await window.connect(DEMO_WINDOW, DEMO);
  const again = await ConnectedWindow.open(file);
  assert.deepEqual([again.place?.graph, again.place?.root], ['Demo', '/second']);
  assert.equal(again.answers(OTHER_WINDOW), false);

  for (const broken of [
    '{',
    '[]',
    '{"id":"x","graph":"","root":null}',
    '{"id":"x","graph":"A","root":"not/absolute"}',
  ]) {
    await writeFile(file, broken);
    assert.equal((await ConnectedWindow.open(file)).place, null, broken);
  }
});

test('notes are read only in the graph of the window, and only once its privacy lists are here', async () => {
  const path = await windowFile();
  const window = await ConnectedWindow.open(path);
  assert.equal(window.mayRead(NOTES), true, 'an Orchestrator without a window has its own configuration');
  assert.equal(window.needsLists(null), false);

  await window.connect(DEMO_WINDOW, DEMO);
  assert.deepEqual([window.mayRead(DEMO), window.needsLists(DEMO)], [false, true]);
  await window.listsArrived(DEMO_WINDOW, 'Notes');
  await window.listsArrived(OTHER_WINDOW, 'Demo');
  await window.listsArrived(undefined, 'Demo');
  assert.equal(window.mayRead(DEMO), false, 'lists of another graph or window do not count');

  await window.listsArrived(DEMO_WINDOW, 'Demo');
  assert.deepEqual([window.mayRead(DEMO), window.needsLists(DEMO), window.needsLists(null)], [true, false, false]);
  assert.equal((await ConnectedWindow.open(path)).mayRead(DEMO), true, 'a restarted Orchestrator still has them');
  assert.equal(window.mayRead(NOTES), false, 'the graph that the Orchestrator was on before');
  assert.equal(window.needsLists(NOTES), true, 'the window went on, but the Orchestrator could not follow yet');

  await window.connect(DEMO_WINDOW, { ...DEMO, root: null });
  assert.equal(window.mayRead({ ...DEMO, root: null }), false, 'the same name in another folder has other lists');
  assert.equal((await ConnectedWindow.open(path)).mayRead({ ...DEMO, root: null }), false);
});

test('after a restart of Logseq the same graph reconnects; another graph never does', async () => {
  let now = 0;
  const window = await ConnectedWindow.open(await windowFile(), () => now);
  await window.connect(DEMO_WINDOW, DEMO);
  const stream = openRequest();
  window.track(DEMO_WINDOW, stream);
  now += LATER_MS;
  assert.equal(await window.offer(OTHER_WINDOW, DEMO, false), false, 'its window is still open');

  stream.emit('close');
  assert.equal(await window.offer(OTHER_WINDOW, DEMO, false), false, 'a stream that reconnects leaves a short gap');
  now += LATER_MS;
  assert.equal(await window.offer(OTHER_WINDOW, NOTES, false), false, 'another graph');
  assert.equal(await window.offer(OTHER_WINDOW, { ...DEMO, root: null }, false), false, 'same name, another folder');
  assert.equal(await window.offer(OTHER_WINDOW, DEMO, false), true);
});

test('the window that lost the Orchestrator gets no further events', async () => {
  const window = await ConnectedWindow.open(await windowFile());
  await window.connect(DEMO_WINDOW, DEMO);
  const [stream, reply, stranger] = [openRequest(true), openRequest(), openRequest(true)];
  window.track(DEMO_WINDOW, stream);
  window.track(DEMO_WINDOW, reply);
  window.track(OTHER_WINDOW, stranger);
  await window.connect(DEMO_WINDOW, NOTES);
  assert.equal(stream.isDestroyed, false, 'a new graph in the same window keeps its streams');
  await window.connect(OTHER_WINDOW, NOTES);
  assert.deepEqual([stream.isDestroyed, reply.isDestroyed, stranger.isDestroyed], [true, false, false]);
});

let rt: Runtime;
let tokens: Tokens;
let address: string;
let file: string;
let demoFolder: string;
let guard: GraphGuard;
let isLogseqBusy = false;

before(async () => {
  const folder = await mkdtemp(join(tmpdir(), 'lsai-window-http-'));
  const paths = dataPaths(join(folder, 'data'));
  await mkdir(paths.root);
  await ensureDataDirs(paths);
  demoFolder = join(folder, 'second', 'graphs', 'Demo');
  await mkdir(demoFolder, { recursive: true });
  await writeFile(join(demoFolder, 'db.sqlite'), '');
  tokens = await loadOrCreateTokens(paths.tokens);
  file = paths.connectedWindow;
  const reader = new GraphReader({ run: new FakeLogseq().run, graph: 'Notes' });
  const policy = new Policy({ deny: [], allow: [] });
  const connectedWindow = await ConnectedWindow.open(file);
  guard = new GraphGuard({
    graph: 'Notes',
    ttlMs: 0,
    mayRead: (place) => connectedWindow.mayRead(place),
    registered: async () => null,
    serverList: async (root) => ({
      ok: !isLogseqBusy,
      json: { data: { servers: [{ graph: root === null ? 'Notes' : 'Demo', 'owner-source': 'electron' }] } },
    }),
  });
  rt = await createRuntime({
    config: mergeConfig(defaultConfig(), { graph: 'Notes', writeGraphs: ['Notes', 'Demo'] }),
    paths,
    tokens,
    connectedWindow,
    graph: {
      cli: new LogseqCli({ bin: '/bin/false', writeGraphs: [], timeoutMs: 1000, concurrency: 1 }),
      reader,
      policy,
      guard,
      tools: readTools({ reader, policy, ensureGraph: () => guard.ensureGraphOpen() }),
    },
    secrets: { has: async () => false, get: async () => null },
  });
  address = `http://127.0.0.1:${await rt.listen(0)}`;
});

after(async () => {
  await shutdown(rt.server);
});

/** The reply about the window itself; the list of windows has its own test. */
const windowState = ({ json: { windows: _windows, ...state } }: { json: Record<string, any> }) => state;

async function ask(window: string | null, method: string, path: string, body?: unknown, token = tokens.plugin) {
  const response = await fetch(`${address}/v1/${path}${window ? `?window=${window}` : ''}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, json: (await response.json()) as Record<string, any> };
}

const graphNow = async (window: string): Promise<unknown> => (await ask(window, 'GET', 'settings')).json.graph;

test('the Orchestrator works with the window that connected it, and its graph moves only with that window', async () => {
  const demo = { graph: 'Demo', path: demoFolder };
  assert.deepEqual(windowState(await ask(DEMO_WINDOW, 'POST', 'window', demo)), {
    isConnected: true,
    graph: 'Demo',
    needsLists: true,
  });
  assert.equal((await ask(DEMO_WINDOW, 'POST', 'active-graph', demo)).status, 200);
  assert.equal(await graphNow(DEMO_WINDOW), 'Demo');

  // The other window does what an open plugin does all the time.
  assert.deepEqual(windowState(await ask(OTHER_WINDOW, 'POST', 'window', { graph: 'Notes' })), {
    isConnected: false,
    graph: 'Demo',
  });
  const refused = await ask(OTHER_WINDOW, 'POST', 'active-graph', { graph: 'Notes' });
  assert.equal(refused.status, 423);
  assert.match(refused.json.error, /works with the Logseq window that shows "Demo"/);
  assert.equal(await graphNow(DEMO_WINDOW), 'Demo');

  assert.equal((await ask(DEMO_WINDOW, 'POST', 'active-graph', { graph: 'Notes' })).status, 200);
  assert.equal(await graphNow(DEMO_WINDOW), 'Notes', 'the connected window opened another graph');
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), {
    id: DEMO_WINDOW,
    ...NOTES,
    hasLists: false,
  });
  assert.equal((await ask(DEMO_WINDOW, 'POST', 'active-graph', demo)).status, 200);
});

const sendLists = (window: string, graph: string) =>
  ask(window, 'POST', 'settings', { privacySync: { graph, rules: { local: [], cloud: [], none: [] } } });

test('a slow Logseq never lets the Orchestrator read a graph before its privacy lists', async () => {
  const pending = /has not sent the privacy lists/;
  const demo = { graph: 'Demo', path: demoFolder };
  await assert.rejects(guard.ensureGraphOpen(), pending, 'the graph is open, but its lists are not here');
  assert.equal((await sendLists(DEMO_WINDOW, 'Demo')).status, 200);
  await guard.ensureGraphOpen();

  // The window goes to "Notes", which Logseq cannot confirm yet, so the panel stops before it sends the lists.
  isLogseqBusy = true;
  assert.equal((await ask(DEMO_WINDOW, 'POST', 'active-graph', { graph: 'Notes' })).status, 409);
  await assert.rejects(guard.ensureGraphOpen(), /took too long/);
  isLogseqBusy = false;
  // A connected app asks now. The Orchestrator finds the graph, but reads nothing there.
  await assert.rejects(guard.ensureGraphOpen(), pending);
  await assert.rejects(guard.refresh(), pending);
  assert.equal((await ask(DEMO_WINDOW, 'POST', 'window', { graph: 'Notes' })).json.needsLists, true);

  assert.equal((await ask(DEMO_WINDOW, 'POST', 'active-graph', { graph: 'Notes' })).status, 200);
  assert.equal((await sendLists(DEMO_WINDOW, 'Demo')).status, 200);
  await assert.rejects(guard.ensureGraphOpen(), pending, 'late lists of the graph before do not count');
  assert.equal((await sendLists(DEMO_WINDOW, 'Notes')).status, 200);
  await guard.ensureGraphOpen();
  assert.equal((await ask(DEMO_WINDOW, 'POST', 'active-graph', demo)).status, 200);
  assert.equal((await sendLists(DEMO_WINDOW, 'Demo')).status, 200);
});

test('another window reads no chat and no setting, and changes nothing', async () => {
  const chat = await rt.store.create('Garden plans');
  const requests: [string, string, unknown?][] = [
    ['GET', 'chats'],
    ['GET', `chats/${chat.id}`],
    ['GET', `chats/${chat.id}/events`],
    ['POST', 'chats', { title: 'x' }],
    ['GET', 'settings'],
    ['POST', 'settings', { bannedWords: [] }],
    ['GET', 'connected-apps'],
    ['GET', 'page-context'],
    ['GET', 'inbox'],
    ['GET', 'panel-state'],
  ];

  for (const window of [OTHER_WINDOW, null, 'not-an-id']) {
    for (const [method, path, body] of requests) {
      assert.equal((await ask(window, method, path, body)).status, 423, `${window} ${method} ${path}`);
    }
  }

  assert.equal((await ask(OTHER_WINDOW, 'GET', 'health')).status, 200);
  assert.equal((await ask(OTHER_WINDOW, 'GET', 'nothing')).status, 404);
});

test('the user moves the Orchestrator to another window with one click, and its streams go along', async () => {
  const chat = await rt.store.create('Seeds');
  const stream = await fetch(`${address}/v1/chats/${chat.id}/events?after=0&window=${DEMO_WINDOW}`, {
    headers: { authorization: `Bearer ${tokens.plugin}`, accept: 'text/event-stream' },
  });
  const reader = stream.body?.getReader();
  await reader?.read();

  assert.equal((await ask(OTHER_WINDOW, 'POST', 'window', { take: true })).status, 400, 'a window without a graph');
  assert.deepEqual(windowState(await ask(OTHER_WINDOW, 'POST', 'window', { graph: 'Notes', take: true })), {
    isConnected: true,
    graph: 'Notes',
    needsLists: true,
  });
  await assert.rejects(guard.ensureGraphOpen(), /has not sent/, 'not the graph of the window before either');
  await assert.rejects(async () => {
    while (!(await reader?.read())?.done);
    throw new Error('ended');
  });
  assert.equal((await ask(OTHER_WINDOW, 'POST', 'active-graph', { graph: 'Notes' })).status, 200);
  assert.equal(await graphNow(OTHER_WINDOW), 'Notes');
  assert.equal((await ask(DEMO_WINDOW, 'GET', 'settings')).status, 423);
});

test('the user chooses a graph from the open windows, and its lists have to arrive first', async () => {
  const demo = { graph: 'Demo', path: demoFolder };
  const { windows } = (await ask(DEMO_WINDOW, 'POST', 'window', demo)).json;
  assert.deepEqual(windows, [
    { id: DEMO_WINDOW, graph: 'Demo', isConnected: false },
    { id: OTHER_WINDOW, graph: 'Notes', isConnected: true },
  ]);

  const stranger = '33333333-3333-4333-8333-333333333333';
  const closed = await ask(OTHER_WINDOW, 'POST', 'window', { graph: 'Notes', moveTo: stranger });
  assert.equal(closed.status, 409);
  assert.match(closed.json.error, /window is closed/);
  assert.equal((await ask(OTHER_WINDOW, 'POST', 'window', { graph: 'Notes', moveTo: 'x' })).status, 400);
  assert.equal(await graphNow(OTHER_WINDOW), 'Notes', 'nothing moved');

  const moved = await ask(OTHER_WINDOW, 'POST', 'window', { graph: 'Notes', moveTo: DEMO_WINDOW });
  assert.deepEqual(windowState(moved), { isConnected: false, graph: 'Demo' });
  await assert.rejects(guard.ensureGraphOpen(), /has not sent/, 'no note before the chosen window is ready');
  assert.equal((await ask(DEMO_WINDOW, 'POST', 'window', demo)).json.needsLists, true);

  const back = await ask(DEMO_WINDOW, 'POST', 'window', { ...demo, moveTo: OTHER_WINDOW });
  assert.equal(back.json.graph, 'Notes');
});

test('a window that stops reporting leaves the list, unless it has the Orchestrator', async () => {
  let now = 0;
  const window = await ConnectedWindow.open(await windowFile(), () => now);
  await window.connect(DEMO_WINDOW, DEMO);
  window.report(DEMO_WINDOW, DEMO);
  window.report(OTHER_WINDOW, NOTES);
  assert.deepEqual(
    window.windows().map(({ graph }) => graph),
    ['Demo', 'Notes'],
  );
  now += 3 * LATER_MS;
  assert.equal(await window.moveTo(OTHER_WINDOW), false);
  window.report(DEMO_WINDOW, null);
  assert.deepEqual(window.windows(), [{ id: DEMO_WINDOW, graph: 'Demo', isConnected: true }]);
});

test('only the panel can say which window has the Orchestrator', async () => {
  const { status } = await ask(DEMO_WINDOW, 'POST', 'window', { graph: 'Demo', take: true }, 'wrong');
  assert.equal(status, 401);
  assert.equal(await graphNow(OTHER_WINDOW), 'Notes');
});

/** Answers like the Logseq program: one graph runs, and every query finds nothing. */
const FAKE_LOGSEQ = `#!/usr/bin/env node
const isList = process.argv.includes('server');
const servers = [{ graph: 'Demo', 'owner-source': 'electron' }];
console.log(JSON.stringify({ status: 'ok', data: isList ? { servers } : { result: [] } }));
`;

test('the started Orchestrator itself waits for the lists, not only the guard of these tests', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'lsai-window-start-'));
  const paths = dataPaths(join(folder, 'data'));
  await mkdir(paths.root);
  await ensureDataDirs(paths);
  const logseqBin = join(folder, 'logseq');
  await writeFile(logseqBin, FAKE_LOGSEQ, { mode: 0o755 });
  const started = await createRuntime({
    config: mergeConfig(defaultConfig(), { graph: 'Demo', logseqBin }),
    paths,
    tokens,
    connectedWindow: await ConnectedWindow.open(paths.connectedWindow),
    secrets: { has: async () => false, get: async () => null },
  });
  const before = address;
  address = `http://127.0.0.1:${await started.listen(0)}`;
  t.after(async () => {
    address = before;
    await shutdown(started.server);
  });

  assert.equal((await ask(DEMO_WINDOW, 'POST', 'window', { graph: 'Demo' })).json.needsLists, true);
  assert.equal((await ask(DEMO_WINDOW, 'POST', 'active-graph', { graph: 'Demo' })).status, 200);
  assert.equal((await ask(DEMO_WINDOW, 'GET', 'skills')).status, 409, 'the skills are read from a page');
  assert.equal((await sendLists(DEMO_WINDOW, 'Demo')).status, 200);
  assert.equal((await ask(DEMO_WINDOW, 'GET', 'skills')).status, 200);
});

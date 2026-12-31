import assert from 'node:assert/strict';
import { request } from 'node:http';
import type { Server } from 'node:http';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { ProjectSummary } from '../../core/src/contracts/projects.ts';
import type { SkillSummary } from '../../core/src/contracts/skills.ts';
import { DEFAULT_HELPER_SETTINGS, HELPER_ORIGIN } from '../../core/src/contracts/helper-app.ts';
import type { HelperEvent, HelperSettings } from '../../core/src/contracts/helper-app.ts';
import { createHelperSupervisor } from '../src/automation/helper-app/helper-supervisor.ts';
import type { HelperEventSink, SupervisorClock } from '../src/automation/helper-app/helper-supervisor.ts';
import { helperEnvironment } from '../src/automation/helper-app/system-tools.ts';
import type { HelperAppControl, HelperStatus } from '../src/automation/helper-app/types.ts';
import { ChatStore } from '../src/chats/chat-store/index.ts';
import { TurnRunner } from '../src/chats/turn-runner/index.ts';
import { dataPaths, ensureDataDirs } from '../src/configuration/bridge-configuration/index.ts';
import { PanelStateStore } from '../src/configuration/panel-state/index.ts';
import { createBridgeServer, listen, shutdown } from '../src/http/bridge-http-server/index.ts';
import { AuditLog } from '../src/observability/audit-log/index.ts';
import { EchoProvider } from '../src/providers/echo-provider.ts';
import { PanelNoteSearch } from '../src/rag/panel-note-search.ts';
import { loadOrCreateTokens } from '../src/security/token-authentication/index.ts';
import type { Tokens } from '../src/security/token-authentication/index.ts';

const HELPER_TOKEN = 'h'.repeat(43);
const APP_PATH = '/Applications/Logseq AI.app';

const INSTALLED: HelperStatus = {
  supported: true,
  installed: true,
  version: '45.8.2',
  pinnedVersion: '45.8.2',
  downloadBytes: 1,
  updateAvailable: false,
  path: APP_PATH,
  progress: null,
};

function fakeHelper(settings: HelperSettings = DEFAULT_HELPER_SETTINGS): HelperAppControl & { saved: HelperSettings } {
  const helper = {
    saved: settings,
    status: async () => INSTALLED,
    install: async () => INSTALLED,
    remove: async () => ({ ...INSTALLED, installed: false, path: null }),
    prepare: async () => undefined,
    matchesToken: async (token: string) => token === HELPER_TOKEN,
    renewToken: async () => undefined,
    settings: async () => helper.saved,
    saveSettings: async (next: HelperSettings) => {
      helper.saved = next;
      return next;
    },
  };
  return helper;
}

/** Timers that run only when the test moves time forward. */
function fakeClock(): SupervisorClock & { advance: (ms: number) => Promise<void> } {
  let now = 0;
  let timers: { at: number; run: () => void; id: number }[] = [];
  let ids = 0;
  return {
    now: () => now,
    setTimeout: (run, ms) => {
      ids += 1;
      timers.push({ at: now + ms, run, id: ids });
      return ids;
    },
    clearTimeout: (handle) => {
      timers = timers.filter((timer) => timer.id !== handle);
    },
    advance: async (ms) => {
      now += ms;
      const due = timers.filter((timer) => timer.at <= now);
      timers = timers.filter((timer) => timer.at > now);
      for (const timer of due) timer.run();
      // Let the supervisor's awaited status and settings reads finish.
      for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
    },
  };
}

function sink(events: HelperEvent[] = []): HelperEventSink {
  return { send: (event) => events.push(event), close: () => undefined };
}

test('the helper starts in the tray, and a helper that keeps stopping is started again after longer waits', async () => {
  const clock = fakeClock();
  const launches: boolean[] = [];
  const supervisor = createHelperSupervisor({
    helper: fakeHelper(),
    launch: (_root, background) => launches.push(background),
    clock,
  });

  supervisor.start();
  await clock.advance(5_000);
  assert.deepEqual(launches, [true]);

  // It connected, then stopped after 10 s: first wait 5 s, then (another short run) 30 s.
  let disconnect = supervisor.connect(sink());
  assert.equal(supervisor.state().running, true);
  await clock.advance(10_000);
  disconnect();
  await clock.advance(4_999);
  assert.equal(launches.length, 1);
  await clock.advance(1);
  assert.equal(launches.length, 2);

  disconnect = supervisor.connect(sink());
  disconnect();
  await clock.advance(29_999);
  assert.equal(launches.length, 2);
  await clock.advance(1);
  assert.equal(launches.length, 3);

  // A run of a minute or more counts as healthy: the next wait is the shortest again.
  disconnect = supervisor.connect(sink());
  await clock.advance(60_000);
  disconnect();
  await clock.advance(5_000);
  assert.equal(launches.length, 4);
  supervisor.dispose();
});

test('a start that never connects counts as failed, and a helper the user quit stays quit', async () => {
  const clock = fakeClock();
  const launches: boolean[] = [];
  const supervisor = createHelperSupervisor({ helper: fakeHelper(), launch: (_r, bg) => launches.push(bg), clock });

  supervisor.start();
  await clock.advance(5_000);
  await clock.advance(30_000); // no connection: wait 5 s, start again
  await clock.advance(5_000);
  assert.equal(launches.length, 2);

  const disconnect = supervisor.connect(sink());
  supervisor.report({ shortcut: 'registered', quitting: true });
  disconnect();
  await clock.advance(20 * 60_000);
  assert.equal(launches.length, 2);
  assert.equal(supervisor.state().report?.shortcut, 'registered');

  // Asking for the window again starts it, in front this time.
  assert.equal(await supervisor.toggle(), 'launched');
  assert.deepEqual(launches.at(-1), false);
  supervisor.dispose();
});

test('toggle and settings go to a running helper; with start-at-login off nothing is started', async () => {
  const clock = fakeClock();
  const launches: boolean[] = [];
  const helper = fakeHelper({ ...DEFAULT_HELPER_SETTINGS, autoStart: false });
  const supervisor = createHelperSupervisor({ helper, launch: (_r, bg) => launches.push(bg), clock });

  supervisor.start();
  await clock.advance(60_000);
  assert.deepEqual(launches, []);

  const events: HelperEvent[] = [];
  supervisor.connect(sink(events));
  assert.equal(await supervisor.toggle(), 'sent');
  supervisor.applySettings({ ...DEFAULT_HELPER_SETTINGS, idleOpacity: 50 });
  supervisor.quit();
  assert.deepEqual(
    events.map((event) => event.type),
    ['toggle', 'settings', 'quit'],
  );
  supervisor.dispose();
});

test("the helper's environment drops Electron's and Node's switches", () => {
  const environment = helperEnvironment({
    HOME: '/home/me',
    ELECTRON_RUN_AS_NODE: '1',
    ELECTRON_ENABLE_LOGGING: '1',
    NODE_OPTIONS: '--require /tmp/x.js',
    DISPLAY: ':0',
  });
  assert.deepEqual(environment, { HOME: '/home/me', DISPLAY: ':0' });
});

// --- The helper's token over HTTP ---

let server: Server;
let port: number;
let tokens: Tokens;
/** What the Bridge asked the plugin on the Connected apps channel. */
const pluginRequests: Record<string, unknown>[] = [];
const launches: boolean[] = [];

before(async () => {
  const root = await mkdtemp(join(tmpdir(), 'lsai-helper-srv-'));
  const paths = dataPaths(root);
  await ensureDataDirs(paths);
  tokens = await loadOrCreateTokens(paths.tokens);
  const store = new ChatStore(paths.chats);
  const turns = new TurnRunner({
    store,
    providers: [new EchoProvider(1)],
    audit: new AuditLog(paths.audit),
    epoch: 'helper-epoch',
  });
  const helperApp = fakeHelper();
  server = createBridgeServer({
    port: 0,
    allowedOrigins: ['lsp://logseq.com', HELPER_ORIGIN],
    tokens,
    store,
    turns,
    helperApp,
    panelState: new PanelStateStore(paths.panelState),
    skills: {
      list: async () => {
        if (!skillPage) throw new Error('graph "Private name" is not open');
        return skillPage;
      },
    },
    projects: {
      list: async () => {
        if (!projectPage) throw new Error('graph "Private name" is not open');
        return projectPage;
      },
    },
    noteSearch: new PanelNoteSearch({
      panelWatching: () => true,
      graph: () => 'AI Sandbox',
      apps: { chatId: 'apps', emit: (_type, data) => void pluginRequests.push(data), app: true },
    }),
    helperSupervisor: createHelperSupervisor({ helper: helperApp, launch: (_r, bg) => launches.push(bg) }),
  });
  port = await listen(server, 0);
});

after(async () => {
  await shutdown(server);
});

type Reply = { status: number; body: string };

/** What the skills page holds; undefined makes the read fail. */
let skillPage: SkillSummary[] | undefined;
/** The same for "AI Projects". */
let projectPage: ProjectSummary[] | undefined;

function call(method: string, path: string, token: string, body?: unknown): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const headers = {
      host: `127.0.0.1:${port}`,
      origin: HELPER_ORIGIN,
      authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    };
    const outgoing = request({ host: '127.0.0.1', port, method, path, headers }, (response) => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => {
        text += chunk;
        // The event stream stays open: its first event is enough.
        if (path.endsWith('/events') && text.includes('\n\n')) {
          response.destroy();
          resolve({ status: response.statusCode ?? 0, body: text });
        }
      });
      response.on('end', () => resolve({ status: response.statusCode ?? 0, body: text }));
    });
    outgoing.on('error', reject);
    if (body !== undefined) outgoing.write(JSON.stringify(body));
    outgoing.end();
  });
}

test("the helper's token reaches its chats and its own routes, and nothing the panel alone may change", async () => {
  assert.equal((await call('GET', '/v1/chats', HELPER_TOKEN)).status, 200);
  assert.equal((await call('GET', '/v1/providers', HELPER_TOKEN)).status, 200);
  // The panel's Inbox is allowed (this test server has no worker, so it answers 404, not 403).
  assert.notEqual((await call('GET', '/v1/inbox', HELPER_TOKEN)).status, 403);

  for (const [method, path] of [
    ['GET', '/v1/keys'],
    ['GET', '/v1/mcp-servers'],
    ['POST', '/v1/mcp-servers'],
    ['GET', '/v1/mcp-sign-ins/00000000-0000-4000-8000-000000000001'],
    ['POST', '/v1/mcp-sign-ins/00000000-0000-4000-8000-000000000001'],
    ['POST', '/v1/settings'],
    ['GET', '/v1/agent'],
    ['GET', '/v1/helper'],
    ['POST', '/v1/helper'],
    ['POST', '/v1/helper/toggle'],
    ['POST', '/v1/helper/settings'],
    ['POST', '/v1/graph-events'],
  ] as const) {
    assert.equal(
      (await call(method, path, HELPER_TOKEN, method === 'POST' ? {} : undefined)).status,
      403,
      `${method} ${path}`,
    );
  }

  const events = await call('GET', '/v1/helper/events', HELPER_TOKEN);
  assert.equal(events.status, 200);
  assert.match(events.body, /"type":"settings"/u);
  assert.equal((await call('POST', '/v1/helper/state', HELPER_TOKEN, { shortcut: 'failed' })).status, 200);

  assert.equal((await call('GET', '/v1/helper/events', tokens.plugin)).status, 403);
  assert.equal((await call('GET', '/v1/chats', 'x'.repeat(43))).status, 401);
});

test('the Logseq AI app gets the list of skills, and a failed read tells it nothing about the graph', async () => {
  const skills = [
    { uuid: 'a558ac4e-ae05-43f3-af22-f167c5f56975', name: 'Haiku', description: 'Answers in 17 syllables' },
  ];
  skillPage = skills;
  const listed = await call('GET', '/v1/skills', HELPER_TOKEN);
  assert.deepEqual([listed.status, JSON.parse(listed.body)], [200, { skills }]);
  skillPage = undefined;
  const failed = await call('GET', '/v1/skills', HELPER_TOKEN);
  assert.equal(failed.status, 409);
  assert.doesNotMatch(failed.body, /Private name/);
  assert.equal((await call('GET', '/v1/skills', 'wrong')).status, 401);
});

test('the Logseq AI app gets the list of projects, and a failed read tells it nothing about the graph', async () => {
  projectPage = [{ uuid: 'a558ac4e-ae05-43f3-af22-f167c5f56976', name: 'Garden' }];
  const listed = await call('GET', '/v1/projects', HELPER_TOKEN);
  assert.deepEqual([listed.status, JSON.parse(listed.body)], [200, { projects: projectPage }]);
  projectPage = undefined;
  const failed = await call('GET', '/v1/projects', HELPER_TOKEN);
  assert.equal(failed.status, 409);
  assert.doesNotMatch(failed.body, /Private name/);
  assert.equal((await call('GET', '/v1/projects', 'wrong')).status, 401);
});

test('the panel toggles the helper and saves its settings; the helper app reports them back', async () => {
  const toggled = await call('POST', '/v1/helper/toggle', tokens.plugin, {});
  assert.equal(toggled.status, 200);
  assert.deepEqual(launches, [false]);

  const saved = await call('POST', '/v1/helper/settings', tokens.plugin, {
    settings: { autoStart: false, shortcut: 'Alt+Space', idleOpacity: 5 },
  });
  assert.equal(saved.status, 200);
  assert.deepEqual(JSON.parse(saved.body), {
    settings: { autoStart: false, shortcut: 'Alt+Space', idleOpacity: 20, alwaysOnTop: true },
  });

  const overview = JSON.parse((await call('GET', '/v1/helper', tokens.plugin)).body) as {
    helper: { installed: boolean; settings: HelperSettings; run: { report: { shortcut: string } | null } };
  };
  assert.equal(overview.helper.installed, true);
  assert.equal(overview.helper.settings.shortcut, 'Alt+Space');
  assert.equal(overview.helper.run.report?.shortcut, 'failed');
});

test('both panels share the tab layout; only the plugin sets the shared chat preferences', async () => {
  const layout = JSON.stringify({ kind: 'group', id: 'g', tabs: [], active: '' });
  const saved = await call('POST', '/v1/panel-state', HELPER_TOKEN, { layout });
  assert.equal(saved.status, 200);
  assert.deepEqual(JSON.parse(saved.body).layout, { text: layout, revision: 1, by: 'app' });

  // The approval rules are among the preferences: the app's token can't change them.
  const refused = await call('POST', '/v1/panel-state', HELPER_TOKEN, { preferences: { chatAutoWrites: true } });
  assert.equal(refused.status, 403);

  const fromPlugin = await call('POST', '/v1/panel-state', tokens.plugin, {
    layout,
    preferences: { chatAutoWrites: true, appearanceFont: 'Menlo', unknownKey: 'dropped' },
  });
  const state = JSON.parse(fromPlugin.body);
  assert.deepEqual(state.layout, { text: layout, revision: 2, by: 'plugin' });
  assert.deepEqual(state.preferences, { appearanceFont: 'Menlo', chatAutoWrites: true });
  assert.deepEqual(JSON.parse((await call('GET', '/v1/panel-state', HELPER_TOKEN)).body), state);

  assert.equal((await call('POST', '/v1/panel-state', HELPER_TOKEN, { layout: 7 })).status, 400);
});

test("the app's window menu changes only always-on-top and idle opacity", async () => {
  const before = JSON.parse((await call('GET', '/v1/helper/window', HELPER_TOKEN)).body).settings;
  const saved = await call('POST', '/v1/helper/window', HELPER_TOKEN, {
    alwaysOnTop: false,
    idleOpacity: 40,
    shortcut: 'Alt+X',
    autoStart: !before.autoStart,
  });
  assert.equal(saved.status, 200);
  assert.deepEqual(JSON.parse(saved.body).settings, { ...before, alwaysOnTop: false, idleOpacity: 40 });
  assert.equal((await call('GET', '/v1/helper/window', tokens.plugin)).status, 403);
});

test("the app's messages get Logseq's note matches through the Bridge, as block refs in the provider's view", async () => {
  const BLOCK = 'a558ac4e-ae05-43f3-af22-f167c5f56975';
  const asked = call('POST', '/v1/note-search', HELPER_TOKEN, {
    ...{ query: 'and the green ones?', provider: 'echo', locality: 'cloud' },
    earlier: ['Which apples are red?', 7, 'thanks'],
  });
  while (pluginRequests.length === 0) await new Promise((resolve) => setTimeout(resolve, 5));
  const [request] = pluginRequests;
  assert.equal(request?.purpose, 'automatic');
  assert.deepEqual(request?.earlier, ['Which apples are red?'], 'a follow-up is searched with its question');
  assert.equal(request?.locality, 'local', "the provider's own locality, not the client's word");

  // Only the plugin answers the search; the app's token may not.
  const answer = { ok: true, refs: [{ uuid: BLOCK, ordinal: 0 }] };
  assert.equal((await call('POST', `/v1/note-search/${String(request?.id)}`, HELPER_TOKEN, answer)).status, 403);
  assert.equal((await call('POST', `/v1/note-search/${String(request?.id)}`, tokens.plugin, answer)).status, 200);
  assert.deepEqual(JSON.parse((await asked).body), { refs: [{ uuid: BLOCK, ordinal: 0 }] });

  assert.equal((await call('POST', '/v1/note-search', HELPER_TOKEN, { query: 'x', provider: 'nope' })).status, 400);
});

test('the app can read page references but cannot publish them or choose a graph', async () => {
  assert.equal((await call('GET', '/v1/page-context', HELPER_TOKEN)).status, 200);
  assert.equal((await call('POST', '/v1/page-context', HELPER_TOKEN, {})).status, 403);
  assert.equal((await call('POST', '/v1/active-graph', HELPER_TOKEN, {})).status, 403);
});

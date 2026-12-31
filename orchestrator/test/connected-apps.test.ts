import assert from 'node:assert/strict';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { AppConnection, ConnectedAppsReply } from '../../core/src/contracts/connected-apps.ts';
import type { DataPaths } from '../src/configuration/orchestrator-configuration/index.ts';
import { shutdown } from '../src/http/orchestrator-http-server/index.ts';
import { clientConfigPath } from '../src/mcp/client-connections/index.ts';
import { ChatgptConnection } from '../src/mcp/connected-apps/chatgpt-connection.ts';
import { ConnectedAppError, ConnectedApps } from '../src/mcp/connected-apps/index.ts';
import { TunnelProcess } from '../src/mcp/chatgpt-tunnel/tunnel-process.ts';
import { clientRuntime, tokenOf } from './fixtures/client-runtime.ts';

const TUNNEL_ID = `tunnel_${'0123456789abcdef'.repeat(2)}`;
const GOOD_KEY = 'sk-test-good-key';
const FAKE_TUNNEL = fileURLToPath(new URL('./fixtures/fake-tunnel-client.mjs', import.meta.url));
const SCRIPT = fileURLToPath(new URL('../bin/logseq-ai-orchestrator.ts', import.meta.url));

const secrets = new Map<string, string>();
let program: string | undefined = FAKE_TUNNEL;
let installError: Error | undefined;
let downloads = 0;
let clock = Date.now();
let apps: ConnectedApps;
let world: Awaited<ReturnType<typeof clientRuntime>>;
let base: string;

function createApps(paths: DataPaths, home: string): ConnectedApps {
  const started = { node: process.execPath, script: SCRIPT, runtimeEnvironment: {} };
  apps = new ConnectedApps({
    place: { home, platform: 'darwin' },
    tokensFile: paths.mcpClients,
    program: started,
    now: () => clock,
    chatgpt: new ChatgptConnection({
      file: paths.chatgptTunnel,
      secrets: {
        has: async (name) => secrets.has(name),
        get: async (name) => secrets.get(name) ?? null,
        set: async (name, value) => Boolean(secrets.set(name, value)),
        remove: async (name) => secrets.delete(name),
      },
      tunnel: new TunnelProcess(paths.run, [60_000]),
      program: {
        find: () => program,
        offer: () => (program === undefined ? { version: '0.0.23', bytes: 28_528_822 } : undefined),
        ensure: async () => {
          downloads += program === undefined ? 1 : 0;
          if (installError) throw installError;
          program = FAKE_TUNNEL;
        },
      },
    }),
  });
  return apps;
}

before(async () => {
  world = await clientRuntime(createApps);
  const port = await world.rt.listen(0);
  base = `http://127.0.0.1:${port}`;
  // The tunnel's adapter finds the Orchestrator as an installed one does.
  process.env.LOGSEQ_AI_DATA_DIR = world.paths.root;
  await writeFile(world.paths.config, JSON.stringify({ port }));
});

after(async () => {
  apps.stop();
  await shutdown(world.rt.server);
});

async function request(path: string, body?: unknown, token = world.tokens.plugin): Promise<Response> {
  return fetch(`${base}/v1/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

async function change(app: string, body: unknown): Promise<ConnectedAppsReply> {
  const response = await request(`connected-apps/${app}`, body);
  assert.equal(response.status, 200, await response.clone().text());
  return (await response.json()) as ConnectedAppsReply;
}

const list = async () => (await (await request('connected-apps')).json()) as ConnectedAppsReply;
const statusOf = (reply: ConnectedAppsReply, id: string) => reply.apps.find((app) => app.id === id);
const token = (app: string) => tokenOf(world.paths.mcpClients, app);
const SERVER = 'logseq-AI-Sandbox';
/** The app's connection to the graph of this Orchestrator. */
const connectionOf = (reply: ConnectedAppsReply, id: string): AppConnection | undefined =>
  statusOf(reply, id)?.connections.find(({ server }) => server === SERVER);

async function tunnelState(wanted: string): Promise<ConnectedAppsReply> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const reply = await list();
    if (reply.tunnel.state === wanted) return reply;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`the tunnel never got to "${wanted}": ${JSON.stringify((await list()).tunnel)}`);
}

test('only the panel can see or change the connections', async () => {
  const appToken = (await token('claude-desktop')) ?? '';
  assert.equal((await request('connected-apps', undefined, appToken)).status, 401);
  assert.equal((await request('connected-apps/codex', { action: 'connect' }, appToken)).status, 401);
  assert.equal((await request('connected-apps/other', { action: 'connect' })).status, 404);
  assert.equal((await request('connected-apps/codex', { action: 'constructor' })).status, 400);
  assert.equal((await request('connected-apps/codex', { action: 'forget-key' })).status, 400);
});

test('Codex: connect writes its config, disconnect takes the entry and the token away', async () => {
  const config = clientConfigPath('codex', { home: world.home, platform: 'darwin' });
  assert.deepEqual(statusOf(await list(), 'codex'), { id: 'codex', isInstalled: false, connections: [] });
  await mkdir(dirname(config));
  await writeFile(config, 'model = "mine"\n');

  const reply = await change('codex', { action: 'connect', graph: 'AI Sandbox' });
  assert.equal(reply.graph, 'AI Sandbox');
  assert.deepEqual(statusOf(reply, 'codex'), {
    ...{ id: 'codex', isInstalled: true },
    connections: [{ server: SERVER, graph: 'AI Sandbox', isOpenGraph: true, needsRepair: false, isRunning: false }],
  });
  assert.match(await readFile(config, 'utf8'), /model = "mine"[\s\S]*\[mcp_servers\.logseq-AI-Sandbox\]/);

  const off = await change('codex', { action: 'disconnect', server: SERVER });
  assert.deepEqual(statusOf(off, 'codex')?.connections, []);
  assert.equal(await readFile(config, 'utf8'), 'model = "mine"\n');
  assert.equal(await token('codex'), undefined);
});

test('Claude Desktop: a moved Orchestrator shows as broken, and Repair fixes it with the same token', async () => {
  // The fixture connected it to a script that is not there.
  const before = await token('claude-desktop');
  assert.equal(connectionOf(await list(), 'claude-desktop')?.needsRepair, true);
  assert.equal(
    connectionOf(await change('claude-desktop', { action: 'repair' }), 'claude-desktop')?.needsRepair,
    false,
  );
  assert.equal(await token('claude-desktop'), before);
});

test('a click that names another graph than the open one connects nothing', async () => {
  const refused = await request('connected-apps/codex', { action: 'connect', graph: 'Demo' });
  assert.equal(refused.status, 400);
  assert.match(await refused.text(), /shows another graph now/);
  assert.equal(await token('codex'), undefined);
});

test('a config file that is not JSON is left alone, and the answer says so', async () => {
  const config = clientConfigPath('claude-desktop', { home: world.home, platform: 'darwin' });
  const good = await readFile(config, 'utf8');
  await writeFile(config, '{ broken');
  const refused = await request('connected-apps/claude-desktop', { action: 'connect' });
  assert.equal(refused.status, 400);
  assert.match(await refused.text(), /isn't valid JSON/);
  assert.equal(await readFile(config, 'utf8'), '{ broken');
  await writeFile(config, good);
});

test('an app is running while it is heard from, and its last tool call is remembered', async () => {
  const call = async (method: string, params = {}) =>
    fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { authorization: `Bearer ${await token('claude-desktop')}`, 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
  await call('ping');
  const opened = connectionOf(await list(), 'claude-desktop');
  assert.deepEqual([opened?.isRunning, opened?.lastUsedAt], [true, undefined]);

  await call('tools/call', { name: 'search_pages', arguments: { query: 'secret question' } });
  const reply = await list();
  assert.equal(connectionOf(reply, 'claude-desktop')?.lastUsedAt, clock);
  assert.doesNotMatch(JSON.stringify(reply), /secret question/);

  clock += 3 * 60_000;
  assert.equal(connectionOf(await list(), 'claude-desktop')?.isRunning, false);
});

test('a refused request shows its reason on the settings page, until the next one is answered', async () => {
  const id = { client: 'claude-desktop', server: SERVER };
  const shown = async () => connectionOf(await list(), 'claude-desktop')?.lastRefusal;
  apps.recordRefusal(id, { reason: 'other-graph', openGraph: 'Notes' });
  assert.deepEqual(await shown(), { reason: 'other-graph', openGraph: 'Notes', at: clock });
  apps.recordRequest(id, { method: 'ping' });
  assert.ok(await shown(), 'a sign of life is no answer');
  apps.recordRequest(id, { method: 'tools/call' });
  assert.equal(await shown(), undefined);
});

test('ChatGPT: what is missing is said, and a failed click leaves it disconnected', async () => {
  const refusal = async (body: object) =>
    (await request('connected-apps/chatgpt', { action: 'connect', ...body })).text();
  program = undefined;
  assert.match(await refusal({ tunnelKey: GOOD_KEY }), /tunnel's id/);
  secrets.clear();
  assert.match(await refusal({ tunnelId: TUNNEL_ID }), /key/);
  assert.equal(downloads, 0, 'nothing is downloaded for a click that cannot work');
  assert.match(await refusal({ tunnelId: 'tunnel_x --log.http-raw-unsafe' }), /not a tunnel id/);
  assert.equal(await token('chatgpt'), undefined);
  assert.equal((await list()).tunnel.state, 'off');
});

test('ChatGPT: a failed download of the tunnel program is said, and leaves no connection', async () => {
  assert.deepEqual((await list()).tunnel.download, { version: '0.0.23', bytes: 28_528_822 });
  installError = new ConnectedAppError('The fingerprint is wrong.');
  const refused = await request('connected-apps/chatgpt', { action: 'connect', tunnelKey: GOOD_KEY });
  installError = undefined;
  assert.equal(refused.status, 400);
  assert.match(await refused.text(), /The fingerprint is wrong/);
  assert.equal(await token('chatgpt'), undefined);
  assert.equal((await list()).tunnel.state, 'off');
});

test('ChatGPT: connect downloads the program and runs the tunnel, whose calls reach the Orchestrator; disconnect ends both', async () => {
  process.env.LOG_HTTP_RAW_UNSAFE = 'true';
  await change('chatgpt', { action: 'connect', tunnelId: TUNNEL_ID, tunnelKey: GOOD_KEY });
  delete process.env.LOG_HTTP_RAW_UNSAFE;
  assert.equal(downloads, 2, 'the failed one, and this one');
  const reply = await tunnelState('connected');
  assert.deepEqual([reply.tunnel.tunnelId, reply.tunnel.hasKey], [TUNNEL_ID, true]);
  const chatgptToken = (await token('chatgpt')) ?? '';
  assert.ok(chatgptToken);
  for (const secret of [GOOD_KEY, chatgptToken]) assert.ok(!JSON.stringify(reply).includes(secret));

  const told = await toldByTunnel();
  assert.deepEqual([told.id, told.key, told.rawLog], [TUNNEL_ID, GOOD_KEY, null]);
  assert.ok(!told.args.join(' ').includes(GOOD_KEY), 'the process list never shows the key');
  assert.match(told.answer, /"search_pages"/, 'the call reached the tools of this Orchestrator');

  const off = await change('chatgpt', { action: 'disconnect' });
  assert.deepEqual([off.tunnel.state, off.tunnel.hasKey, statusOf(off, 'chatgpt')?.connections], ['off', true, []]);
  assert.equal(await token('chatgpt'), undefined);
});

async function toldByTunnel(): Promise<{ id: string; key: string; rawLog: null; args: string[]; answer: string }> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const file = (await readdir(world.paths.run)).find((name) => name.endsWith('.told.json'));
    if (file) return JSON.parse(await readFile(join(world.paths.run, file), 'utf8'));
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('the tunnel never called the Orchestrator');
}

test('ChatGPT: a refused key and a program that stops are shown as such', async () => {
  await change('chatgpt', { action: 'connect', tunnelKey: 'sk-test-refused-key' });
  assert.equal((await tunnelState('failed')).tunnel.problem, 'key-refused');
  await change('chatgpt', { action: 'connect', tunnelKey: 'sk-test-crash-key' });
  assert.equal((await tunnelState('failed')).tunnel.problem, 'stopped');

  const forgotten = await change('chatgpt', { action: 'forget-key' });
  assert.deepEqual([forgotten.tunnel.state, forgotten.tunnel.hasKey], ['off', false]);
  assert.equal(secrets.size, 0);
});

test('the tunnel comes back with the Orchestrator only while ChatGPT is connected', async () => {
  await apps.start();
  assert.equal((await list()).tunnel.state, 'off');
  await change('chatgpt', { action: 'connect', tunnelKey: GOOD_KEY });
  await tunnelState('connected');
  apps.stop();
  assert.equal((await list()).tunnel.state, 'failed', 'a stopped tunnel never reads as connected');
  await apps.start();
  await tunnelState('connected');
});

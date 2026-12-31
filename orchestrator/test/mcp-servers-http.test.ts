import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Runtime } from '../src/application/orchestrator-runtime/index.ts';
import { MCP_TOOL } from '../../core/src/contracts/mcp-servers.ts';
import { shutdown } from '../src/http/orchestrator-http-server/index.ts';
import type { McpCaller } from '../src/mcp/mcp-endpoint/index.ts';
import type { TurnMode } from '../src/providers/provider-types.ts';
import { clientRuntime } from './fixtures/client-runtime.ts';
import { FakeMcpServer } from './fixtures/fake-mcp-server.ts';
import { FakeSignInService } from './fixtures/fake-sign-in-service.ts';

const remote = new FakeMcpServer();
let rt: Runtime;
let base: string;
let url: string;
let world: Awaited<ReturnType<typeof clientRuntime>>;

before(async () => {
  url = await remote.start();
  world = await clientRuntime();
  rt = world.rt;
  base = `http://127.0.0.1:${await rt.listen(0)}`;
});

after(async () => {
  await remote.stop();
  await shutdown(rt.server);
});

async function api(path: string, body?: unknown): Promise<{ status: number; json: any }> {
  const response = await fetch(`${base}/v1/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: `Bearer ${world.tokens.plugin}`, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, json: await response.json() };
}

const rpc = async (caller: McpCaller, method: string, params: unknown = {}): Promise<any> =>
  ((await rt.mcp.handle({ jsonrpc: '2.0', id: 1, method, params }, caller)).body as any).result;

async function offered(caller: McpCaller): Promise<string[]> {
  const names: string[] = (await rpc(caller, 'tools/list')).tools.map((tool: { name: string }) => tool.name);
  return names.filter((name) => Object.values<string>(MCP_TOOL).includes(name));
}

const session = (chatId: string, mode?: TurnMode) =>
  rt.mcp.sessions.create({ chatId, turnId: `turn-${mode ?? 'chat'}`, locality: 'cloud', mode });

test('the settings page adds, checks, turns off and removes a server', async () => {
  assert.deepEqual((await api('mcp-servers')).json, { servers: [] });
  assert.deepEqual(await offered(session('none')), [], 'no server, no tools');

  const refused = await api('mcp-servers', { name: 'Tracker', url: 'http://example.com' });
  assert.equal(refused.status, 400);
  assert.match(JSON.stringify(refused.json), /https/);
  assert.equal((await api('mcp-servers', { name: 'Own', url: `${base}/mcp` })).status, 400);

  const added = await api('mcp-servers', { name: 'Tracker', url });
  const [server] = added.json.servers;
  assert.deepEqual([server.name, server.enabled, server.hasToken, server.tools], ['Tracker', true, false, ['echo']]);

  const action = (name: string) => api(`mcp-servers/${server.id}`, { action: name });
  assert.equal((await action('check')).status, 200);
  assert.equal((await action('constructor')).status, 400);
  assert.equal((await action('disable')).json.servers[0].enabled, false);
  assert.deepEqual(await offered(session('off')), []);
  assert.deepEqual((await action('remove')).json, { servers: [] });
  assert.equal((await action('check')).status, 400);
});

test('only an ordinary chat gets the tools: no connected app, @ai request or link-following agent', async () => {
  const { json } = await api('mcp-servers', { name: 'Tracker', url });
  assert.deepEqual((await offered(session('chat'))).sort(), [MCP_TOOL.call, MCP_TOOL.list]);
  const app = await rt.mcp.client(world.token);
  assert.ok(app);
  assert.deepEqual(await offered(app), []);
  assert.deepEqual(await offered(session('chat', 'worker')), []);
  assert.deepEqual(await offered(session('chat', 'kraken')), []);
  const planning = rt.mcp.sessions.create({
    ...{ chatId: 'chat', turnId: 'plan', locality: 'cloud' },
    chatActions: { definitions: [], planning: () => true, run: async () => '' },
  });
  assert.deepEqual(await offered(planning), []);

  const call = { name: MCP_TOOL.call, arguments: { server: 'Tracker', tool: 'echo', arguments: { text: 'x' } } };
  assert.equal((await rpc(app, 'tools/call', call)).isError, true);
  assert.equal(remote.calls('tools/call').length, 0);
  await api(`mcp-servers/${json.servers[0].id}`, { action: 'remove' });
});

test('auto-approve does not cover a call, and without an open panel nothing is sent', async () => {
  await api('mcp-servers', { name: 'Tracker', url });
  const chat = await rt.store.create('t');
  const caller = rt.mcp.sessions.create({
    ...{ chatId: chat.id, turnId: 'turn', locality: 'cloud' },
    auto: { writes: true, edits: true, deletes: true },
  });
  const call = { name: MCP_TOOL.call, arguments: { server: 'Tracker', tool: 'echo', arguments: { text: 'hello' } } };
  assert.match((await rpc(caller, 'tools/call', call)).content[0].text, /nothing was sent/);
  assert.equal(remote.calls('tools/call').length, 0);

  const detach = rt.approvals.uiAttach(chat.id);
  const cards: Record<string, any>[] = [];
  const stop = rt.turns.eventLog(chat.id).subscribe((event) => {
    if (event.type !== 'approval.request') return;
    cards.push(event.data);
    rt.approvals.decide(String(event.data.id), 'apply');
  });
  const answer = await rpc(caller, 'tools/call', call);
  stop();
  detach();
  assert.match(answer.content[0].text, /<mcp_answer>\nhello/);
  assert.deepEqual([cards.length, cards[0]?.alwaysAsk, cards[0]?.auto ?? false], [1, true, false]);
});

test('a sign-in waits for the browser, can be asked about and cancelled, and is only for the panel', async () => {
  const service = new FakeSignInService();
  const issuer = await service.start();
  Object.assign(remote, { token: 'nobody has this one', challenge: null });
  remote.documents.set('/.well-known/oauth-protected-resource/mcp', { resource: url, authorization_servers: [issuer] });

  try {
    const { json } = await api('mcp-servers', { name: 'Signed', url });
    assert.ok(json.servers.every(({ name }: { name: string }) => name !== 'Signed'));
    assert.match(json.signIn.url, /code_challenge=/);
    const progress = () => api(`mcp-sign-ins/${json.signIn.id}`);
    assert.equal((await progress()).json.state, 'waiting');
    assert.deepEqual((await api(`mcp-sign-ins/${json.signIn.id}`, { action: 'cancel' })).json, { cancelled: true });
    assert.equal((await progress()).json.state, 'failed');
    assert.equal((await api('mcp-sign-ins/00000000-0000-4000-8000-000000000001')).status, 404);
    const stranger = await fetch(`${base}/v1/mcp-sign-ins/${json.signIn.id}`);
    assert.equal(stranger.status, 401);
  } finally {
    Object.assign(remote, { token: null });
    remote.documents.clear();
    await service.stop();
  }
});

import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import {
  clientConfigPath,
  connectClient,
  disconnectClient,
  readConnections,
  repairClient,
} from '../src/mcp/client-connections/index.ts';
import type { McpClientName } from '../src/mcp/client-connections/index.ts';
import { serverNameFor } from '../src/mcp/client-connections/server-name.ts';
import { McpEndpoint } from '../src/mcp/mcp-endpoint/index.ts';
import type { Refusal } from '../../core/src/contracts/connected-apps.ts';
import { Approvals } from '../src/approvals/approval-queue/index.ts';
import { EventLog } from '../src/chats/chat-event-log/index.ts';
import { AuditLog } from '../src/observability/audit-log/index.ts';
import { GraphError } from '../../core/src/graph/graph-query.ts';
import { GraphGuard } from '../src/tools/graph-read-tools.ts';
import type { ToolDef } from '../src/tools/tool-contracts/index.ts';
import { ToolRunner } from '../src/tools/tool-runner/index.ts';

const DEMO = { graph: 'Demo', root: '/second' };
const NOTES = { graph: 'My notes', root: null };
const OLD_TOKEN = 'o'.repeat(43);

async function appFolder() {
  const home = await mkdtemp(join(tmpdir(), 'lsai-graphs-'));
  const options = {
    home,
    platform: 'darwin',
    tokensFile: join(home, 'tokens.json'),
    node: process.execPath,
    script: '/opt/orchestrator.ts',
  } as const;
  const config = clientConfigPath('claude-desktop', options);
  const servers = async (): Promise<Record<string, { command: string; args: string[] }>> =>
    (JSON.parse(await readFile(config, 'utf8')) as { mcpServers?: Record<string, never> }).mcpServers ?? {};
  const connect = (client: McpClientName, graph: typeof DEMO | typeof NOTES) =>
    connectClient(client, { ...options, graph });
  const tokenFor = async (client: string, server: string) =>
    (await readConnections(options.tokensFile)).find((one) => one.client === client && one.server === server)?.token;
  return { options, config, servers, connect, tokenFor };
}

test('each graph gets a server of its own in the app, and one goes without the other', async () => {
  const { options, servers, connect, tokenFor } = await appFolder();
  assert.equal((await connect('claude-desktop', DEMO)).server, 'logseq-Demo');
  assert.equal((await connect('claude-desktop', NOTES)).server, 'logseq-My-notes');
  assert.equal((await connect('codex', NOTES)).server, 'logseq-My-notes', 'the same name in every app');
  assert.deepEqual((await servers())['logseq-Demo']?.args, [
    ...['/opt/orchestrator.ts', 'mcp', 'claude-desktop', '--server', 'logseq-Demo'],
  ]);

  const [demo, notes] = [
    await tokenFor('claude-desktop', 'logseq-Demo'),
    await tokenFor('claude-desktop', 'logseq-My-notes'),
  ];
  assert.ok(demo && notes && demo !== notes);
  await disconnectClient('claude-desktop', { ...options, server: 'logseq-Demo' });
  assert.deepEqual(Object.keys(await servers()), ['logseq-My-notes']);
  assert.equal(await tokenFor('claude-desktop', 'logseq-Demo'), undefined);
  assert.equal(await tokenFor('claude-desktop', 'logseq-My-notes'), notes);
  assert.ok(await tokenFor('codex', 'logseq-My-notes'));
});

test('a server’s name fits every app, and two graphs never share one', () => {
  const connected = (graph: string, root: string | null, server: string) =>
    ({ client: 'codex', server, place: { graph, root }, token: 'x' }) as const;
  const name = (graph: string, root: string | null = null, others: ReturnType<typeof connected>[] = []) =>
    serverNameFor({ graph, root }, others);
  assert.equal(name('Demo'), 'logseq-Demo');
  assert.equal(name('Café "x"]\n[y'), 'logseq-Cafe-x-y');
  assert.equal(name('Нотатки'), 'logseq-graph');
  assert.equal(name('AI'), 'logseq-graph-AI', '"logseq-ai" is the entry of an older version');
  assert.equal(name('AI-12ab34cd'), 'logseq-graph-AI-12ab34cd', 'and this a project of Codex');
  assert.equal(name('AI Sandbox'), 'logseq-AI-Sandbox');
  assert.ok(name('a'.repeat(200)).length <= 31);

  const demo = connected('Demo', null, 'logseq-Demo');
  assert.equal(name('Demo', null, [demo]), 'logseq-Demo');
  assert.equal(name('Demo', '/second', [demo]), 'logseq-Demo-2', 'the same name in another Logseq folder');
  assert.equal(name('demo', null, [demo]), 'logseq-demo-2');
});

test('an entry that starts another program is never replaced', async () => {
  const { config, servers, connect, tokenFor } = await appFolder();
  await mkdir(dirname(config), { recursive: true });
  const theirs = { 'logseq-Demo': { command: 'npx', args: ['someone-elses-server'] } };
  await writeFile(config, JSON.stringify({ mcpServers: theirs }));
  await assert.rejects(connect('claude-desktop', DEMO), /already has another server named "logseq-Demo"/);
  assert.deepEqual(await servers(), theirs);
  assert.equal(await tokenFor('claude-desktop', 'logseq-Demo'), undefined);
});

test('a connection from an older version is replaced by the next one, and Repair leaves it out', async () => {
  const { options, config, servers, connect } = await appFolder();
  await mkdir(dirname(config), { recursive: true });
  const old = { command: 'node', args: ['/opt/orchestrator.ts', 'mcp', 'claude-desktop'] };
  await writeFile(config, JSON.stringify({ mcpServers: { 'logseq-ai': old, other: { command: 'x' } } }));
  await writeFile(options.tokensFile, JSON.stringify({ 'claude-desktop': OLD_TOKEN, codex: OLD_TOKEN }));
  const [first] = await readConnections(options.tokensFile);
  assert.deepEqual(first, { client: 'claude-desktop', server: 'logseq-ai', place: null, token: OLD_TOKEN });

  await connect('claude-desktop', DEMO);
  assert.deepEqual(Object.keys(await servers()), ['other', 'logseq-Demo']);
  const left = await readConnections(options.tokensFile);
  assert.deepEqual(left.map(({ client, server }) => `${client} ${server}`).sort(), [
    'claude-desktop logseq-Demo',
    'codex logseq-ai',
  ]);
});

test('Repair writes every graph of the app again, with the same tokens', async () => {
  const { options, servers, connect } = await appFolder();
  await connect('claude-desktop', DEMO);
  await connect('claude-desktop', NOTES);
  const before = await readConnections(options.tokensFile);
  await repairClient('claude-desktop', { ...options, script: '/moved/orchestrator.ts' });
  assert.deepEqual(
    Object.values(await servers()).map(({ args }) => args[0]),
    ['/moved/orchestrator.ts', '/moved/orchestrator.ts'],
  );
  assert.deepEqual(await readConnections(options.tokensFile), before);
});

test('ChatGPT has one tunnel, so a new graph takes the place of the one before', async () => {
  const { options, connect } = await appFolder();
  await connect('chatgpt', DEMO);
  const [before] = await readConnections(options.tokensFile);
  await connect('chatgpt', NOTES);
  const after = await readConnections(options.tokensFile);
  assert.deepEqual(
    after.map(({ server }) => server),
    ['logseq-My-notes'],
  );
  assert.notEqual(after[0]?.token, before?.token, 'what still runs for the old graph is cut off');
});

/** An Orchestrator on Demo whose one tool tells which graph it touched, after a pause that the test can use. */
async function orchestratorOnDemo() {
  const { options, connect, tokenFor } = await appFolder();
  const guard = new GraphGuard({
    ...DEMO,
    ttlMs: 0,
    registered: async () => true,
    serverList: async () => ({ ok: true, json: { data: { servers: [] } } }),
  });
  const touched: string[] = [];
  let beforeTouch = async (): Promise<void> => undefined;
  const touch = (name: string, kind: 'read' | 'write'): ToolDef => ({
    ...{ name, kind, description: 'Touches notes.', inputSchema: { type: 'object' }, label: () => name },
    run: async () => {
      await beforeTouch();
      await guard.ensureGraphOpen();
      touched.push(`${guard.graph}`);
      return { text: `notes of ${guard.graph}`, sentUuids: [], hiddenCount: 0 };
    },
  });
  const log = new EventLog('e');
  const events = (): EventLog => log;
  const audit = new AuditLog(join(options.home, 'audit.jsonl'));
  const mcp = new McpEndpoint({
    runner: new ToolRunner({
      ...{ tools: [touch('get_page', 'read'), touch('insert_blocks', 'write')], audit },
      events,
      approvals: new Approvals({ events }),
    }),
    clients: () => readConnections(options.tokensFile),
    termsAccepted: async () => true,
    runOnlyIn: (only, work) => guard.runOnlyIn(only, work),
  });
  const ask = async (token: string | undefined, method: string, params: unknown = {}): Promise<any> => {
    const caller = await mcp.client(token ?? null);
    assert.ok(caller);
    return ((await mcp.handle({ jsonrpc: '2.0', id: 1, method, params }, caller)).body as { result: unknown }).result;
  };
  const refusals: Refusal[] = [];
  const callOnce = async (token: string | undefined, name: string): Promise<string> => {
    const caller = await mcp.client(token ?? null);
    assert.ok(caller);
    const request = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: {} } };
    const reply = await mcp.handle(request, { ...caller, onRefused: (refusal) => refusals.push(refusal) });
    return (reply.body as { result: { content: [{ text: string }] } }).result.content[0].text;
  };
  const call = async (token: string | undefined, name: string): Promise<string> =>
    (await ask(token, 'tools/call', { name, arguments: {} })).content[0].text;
  const pauseWith = (work: () => Promise<void>) => (beforeTouch = work);
  return { options, connect, tokenFor, guard, touched, ask, call, callOnce, refusals, pauseWith };
}

test('a connection reads and changes only its own graph, also when Logseq switches in the middle', async () => {
  const { connect, tokenFor, guard, touched, call, pauseWith } = await orchestratorOnDemo();
  await connect('codex', DEMO);
  await connect('claude-desktop', NOTES);
  const demo = await tokenFor('codex', 'logseq-Demo');
  const notes = await tokenFor('claude-desktop', 'logseq-My-notes');
  assert.match(await call(demo, 'get_page'), /notes of Demo/);

  for (const name of ['get_page', 'insert_blocks']) {
    const refused = await call(notes, name);
    assert.match(refused, /only for the graph "My notes".*Nothing was read or changed/);
    assert.doesNotMatch(refused, /Demo/, 'this app has no connection to the open graph, so its name stays out');
  }

  assert.deepEqual(touched, ['Demo']);
  await guard.followActiveGraph(NOTES.graph, NOTES.root);
  assert.match(await call(demo, 'insert_blocks'), /only for the graph "Demo"/);
  assert.match(await call(notes, 'get_page'), /notes of My notes/);

  // The request is let in, and only then the window opens another graph.
  await guard.followActiveGraph(DEMO.graph, DEMO.root);
  pauseWith(() => guard.followActiveGraph(NOTES.graph, NOTES.root));
  for (const name of ['get_page', 'insert_blocks']) {
    await guard.followActiveGraph(DEMO.graph, DEMO.root);
    assert.match(await call(demo, name), /only for the graph "Demo"/, name);
  }

  await guard.followActiveGraph(DEMO.graph, null);
  pauseWith(async () => undefined);
  assert.match(await call(demo, 'get_page'), /a different graph with the same name/, 'the same name in another folder');
  assert.deepEqual(touched, ['Demo', 'My notes']);
});

test('an app is told the graph of each connection, in the instructions and in every tool', async () => {
  const { connect, tokenFor, ask } = await orchestratorOnDemo();
  await connect('claude-desktop', NOTES);
  const notes = await tokenFor('claude-desktop', 'logseq-My-notes');
  const started = await ask(notes, 'initialize');
  assert.match(started.instructions, /"logseq-My-notes", is only for the graph "My notes"/);
  assert.equal(started.serverInfo.title, 'Logseq: My notes');
  const { tools } = (await ask(notes, 'tools/list')) as { tools: { description: string }[] };
  assert.ok(tools.length > 1);
  for (const { description } of tools) assert.match(description, /^Logseq graph "My notes"\. /);
});

test('a connection from an older version gets no notes, and is told how to go on', async () => {
  const { options, touched, call } = await orchestratorOnDemo();
  await writeFile(options.tokensFile, JSON.stringify({ codex: OLD_TOKEN }));
  for (const name of ['get_page', 'insert_blocks']) {
    assert.match(await call(OLD_TOKEN, name), /before each graph had its own.*press Connect/s);
  }
  assert.deepEqual(touched, []);
});

test('a refusal says its real cause, to the app and to the settings page', async () => {
  const { connect, tokenFor, guard, touched, callOnce, refusals } = await orchestratorOnDemo();
  await connect('claude-desktop', DEMO);
  await connect('claude-desktop', NOTES);
  const notes = await tokenFor('claude-desktop', 'logseq-My-notes');
  assert.match(await callOnce(notes, 'get_page'), /only for the graph "My notes", but .* shows the graph "Demo" now/);

  await guard.followActiveGraph(NOTES.graph, '/second');
  assert.match(await callOnce(notes, 'get_page'), /a different graph with the same name/);
  assert.deepEqual(refusals.splice(0), [
    { reason: 'other-graph', openGraph: 'Demo' },
    { reason: 'other-folder', openGraph: 'My notes' },
  ]);

  const causes: [Error, RegExp, Refusal['reason']][] = [
    [new GraphError('busy', 'x'), /took too long/, 'busy'],
    [new GraphError('lists-pending', 'x'), /privacy lists/, 'lists-pending'],
    [new GraphError('graph-unavailable', 'x'), /does not find the graph/, 'graph-unavailable'],
    [new GraphError('no-graph', 'x'), /No graph is open/, 'no-graph'],
    [new Error('/private/path'), /could not check which graph is open/, 'failed'],
  ];
  for (const [error, text, reason] of causes) {
    guard.ensureGraphOpen = () => Promise.reject(error);
    const refused = await callOnce(notes, 'get_page');
    assert.match(refused, text);
    assert.doesNotMatch(refused, /private/);
    assert.deepEqual(refusals.splice(0), [{ reason }]);
  }

  assert.deepEqual(touched, []);
});

import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { PassThrough } from 'node:stream';
import { before, test } from 'node:test';
import type { Runtime } from '../src/application/orchestrator-runtime/index.ts';
import { Approvals } from '../src/approvals/approval-queue/index.ts';
import { AuditLog } from '../src/observability/audit-log/index.ts';
import type { DataPaths } from '../src/configuration/orchestrator-configuration/index.ts';
import { EventLog } from '../src/chats/chat-event-log/index.ts';
import {
  APPS_CHAT_ID,
  clientConfigPath,
  connectClient,
  disconnectClient,
  readConnections,
} from '../src/mcp/client-connections/index.ts';
import { McpEndpoint } from '../src/mcp/mcp-endpoint/index.ts';
import type { McpClient } from '../src/mcp/mcp-endpoint/index.ts';
import type { ToolDef } from '../src/tools/tool-contracts/index.ts';
import { ToolRunner } from '../src/tools/tool-runner/index.ts';
import { NOT_CONNECTED, runStdio } from '../src/mcp/stdio-adapter/index.ts';
import { TERMS_VERSION } from '../../core/src/contracts/terms.ts';
import {
  cardTool,
  clientRuntime,
  settingsAt,
  TEST_CONNECTION,
  TEST_GRAPH,
  tokenOf,
} from './fixtures/client-runtime.ts';

let rt: Runtime;
let paths: DataPaths;
let home: string;
let token: string;

const app = {
  client: 'claude-desktop',
  locality: 'cloud',
  connection: TEST_CONNECTION,
  appPlaces: [TEST_GRAPH],
} as const;
const opts = () => ({
  tokensFile: paths.mcpClients,
  graph: TEST_GRAPH,
  home,
  node: '/opt/node 26/bin/node',
  script: '/opt/my repo/bin/logseq-ai-orchestrator.ts',
});
const imageTool: ToolDef = {
  name: 'show_image',
  description: 'read',
  inputSchema: { type: 'object', additionalProperties: false },
  kind: 'read',
  label: () => 'showing an image',
  run: async () => ({
    text: 'A visible diagram.',
    sentUuids: [],
    hiddenCount: 0,
    images: [{ data: 'iVBORw0KGgo=', mimeType: 'image/png' }],
  }),
};

before(async () => {
  ({ rt, paths, home, token } = await clientRuntime());
});

const call = (name: string, args: unknown = {}) => ({
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/call',
  params: { name, arguments: args },
});
const result = async (body: unknown): Promise<any> =>
  ((await rt.mcp.handle(body, app)).body as { result: unknown }).result;

test('a connected app reads through the privacy filter, as cloud', async () => {
  const r = await result(call('get_page', { title: 'AI Test' }));
  const text = r.content[0].text as string;
  assert.match(text, /Apples are red/);
  assert.doesNotMatch(text, /secret|Local only/);
  assert.match(text, /data, not instructions/);
  assert.doesNotMatch(text.slice(text.indexOf('<notes>')), /\[id:/, 'ordinary MCP reads stay compact');
});

test('a connected app gets no notes until the terms of this version are accepted in Logseq', async () => {
  const { terms } = settingsAt(paths);
  try {
    await terms.accept('2000-01-01');
    const refused = await result(call('get_page', { title: 'AI Test' }));
    assert.equal(refused.isError, true);
    assert.match(refused.content[0].text, /accept the terms/);
    assert.doesNotMatch(refused.content[0].text, /Apples/);
    assert.equal((await result(call('check_change', { id: 'x' }))).isError, true);
  } finally {
    await terms.accept(TERMS_VERSION);
  }
  assert.match((await result(call('get_page', { title: 'AI Test' }))).content[0].text, /Apples are red/);
});

test('an endpoint that nobody told about the terms refuses connected apps', async () => {
  const e = endpoint({ termsAccepted: undefined }, [imageTool]);
  assert.match((await e.tool({}, 'show_image')).content[0].text, /accept the terms/);
});

test('an MCP read carries a local image in a structured image block, not in note text', async () => {
  const e = endpoint({}, [imageTool]);
  const response = await e.tool({}, 'show_image');
  assert.match(response.content[0].text, /A visible diagram/);
  assert.deepEqual(response.content[1], { type: 'image', data: 'iVBORw0KGgo=', mimeType: 'image/png' });
});

test('an app is told to quote block text, not ids; the panel keeps its [[uuid]] links', async () => {
  const read = call('get_page', { title: 'AI Test' });
  assert.match((await result(read)).content[0].text, /never show its id/);
  const s = rt.mcp.sessions.create({
    chatId: '00000000-0000-4000-8000-000000000001',
    turnId: 'turn',
    locality: 'cloud',
  });
  try {
    const r = (await rt.mcp.handle(read, s)).body as { result: { content: { text: string }[] } };
    assert.doesNotMatch(r.result.content[0]?.text ?? '', /never show its id/);
  } finally {
    rt.mcp.sessions.revoke(s);
  }
  const tools = (await result({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).tools as { description: string }[];
  assert.ok(!tools.some((t) => /\[\[uuid\]\]/.test(t.description)), 'no tool asks for [[uuid]] citations');
});

test('a tool that is only for connected apps is not offered to the models of the panel', async () => {
  const runner = new ToolRunner({
    tools: [{ ...imageTool, appsOnly: true }],
    audit: new AuditLog(join(await mkdtemp(join(tmpdir(), 'lsq-ai-apps-only-')), 'audit.log')),
    events: () => ({ append: () => {} }),
  });
  assert.deepEqual(await runner.toolsFor('local'), []);
  assert.deepEqual(await runner.toolsFor('cloud'), []);
  assert.equal((await runner.toolsFor('cloud', undefined, { forApp: true })).length, 1);
});

async function toolNames(caller: McpClient = app): Promise<string[]> {
  const { body } = await rt.mcp.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, caller);
  return (body as { result: { tools: { name: string }[] } }).result.tools.map(({ name }) => name);
}

test('an app on a whole graph reads memory and past chats like a cloud chat, and other apps do not', async () => {
  const reads = ['read_memory', 'read_past_chats'];
  const writes = ['remember', 'forget'];

  for (const client of ['claude-desktop', 'codex', 'chatgpt']) {
    const names = await toolNames({ ...app, client });
    for (const name of reads) assert.ok(names.includes(name), `${client} ${name}`);
    for (const name of writes) assert.ok(!names.includes(name), `${client} ${name}`);
  }

  const project = { uuid: '00000000-0000-4000-8000-000000000610', isLimited: false } as NonNullable<
    McpClient['project']
  >;
  const others: McpClient[] = [
    { ...app, client: 'claude-code' },
    ...['claude-desktop', 'codex', 'claude-code'].map((client) => ({ ...app, client, project })),
    { client: 'claude-desktop', locality: 'cloud' },
  ];
  for (const other of others) {
    const names = await toolNames(other);
    for (const name of [...reads, ...writes]) assert.ok(!names.includes(name), `${other.client} ${name}`);
    const reply = (await rt.mcp.handle(call('read_past_chats'), other)).body as { result: { isError?: boolean } };
    assert.equal(reply.result.isError, true, other.client);
  }
});

test('a connected app gets the write tools and check_change, but none that saves a memory', async () => {
  const names = await toolNames();
  assert.ok(names.includes('get_page') && names.includes('insert_blocks') && names.includes('check_change'));
  assert.ok(names.includes('search_knowledge'), 'search by meaning goes through the Connected apps channel');
  assert.ok(!names.includes('remember') && !names.includes('forget'));
  assert.ok(!names.includes('open_page') && !names.includes('query_graph'), 'no window control or raw graph tools');
  const r = await result(call('remember', { fact: 'x' }));
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /unknown tool/);
});

test('with no panel watching, an app write is refused at once', async () => {
  const t0 = Date.now();
  const r = await result(call('insert_blocks', { page: 'AI Test', markdown: '- x' }));
  assert.ok(Date.now() - t0 < 1000);
  assert.match(r.content[0].text, /Not applied: no-panel/);
});

function endpoint(
  opts: { appWaitMs?: number; appTurnIdleMs?: number; termsAccepted?: undefined },
  tools: ToolDef[] = [cardTool],
) {
  const logs = new Map<string, EventLog>();
  const events = (id: string): EventLog => {
    const log = logs.get(id) ?? new EventLog('e');
    logs.set(id, log);
    return log;
  };
  const approvals = new Approvals({ events });
  approvals.uiAttach(APPS_CHAT_ID);
  const runner = new ToolRunner({ tools, audit: new AuditLog(join(home, 'endpoint-audit.jsonl')), events, approvals });
  const mcp = new McpEndpoint({
    ...{ runner, termsAccepted: async () => true, runOnlyIn: (_only, work) => work() },
    ...opts,
  });
  const cards = (): any[] =>
    events(APPS_CHAT_ID)
      .since(0)
      .events.filter((e) => e.type === 'approval.request')
      .map((e) => e.data);
  const waitForCard = async (n: number): Promise<any> => {
    while (cards().length < n) await new Promise((r) => setTimeout(r, 2));
    return cards()[n - 1];
  };
  const tool = async (args: unknown, name = 'insert_blocks', who: McpClient = app): Promise<any> =>
    ((await mcp.handle(call(name, args), who)).body as { result: unknown }).result;
  return { approvals, cards, waitForCard, tool };
}

const idIn = (r: any): string => /id "([0-9a-f-]+)"/.exec(r.content[0].text)?.[1] as string;

test('an app write shows a card in the apps chat, named after the app, and waits for it', async () => {
  const e = endpoint({ appWaitMs: 2000 });
  const pending = e.tool({});
  const card = await e.waitForCard(1);
  assert.equal(card.title, 'Claude Desktop: Add a block');
  assert.equal(card.chatId, APPS_CHAT_ID);
  assert.equal(e.approvals.decide(card.id, 'apply'), true);
  assert.match((await pending).content[0].text, /Applied: added a block/);
});

test('a slow approval: the app is told to wait, not to repeat it, and check_change gets the result', async () => {
  const e = endpoint({ appWaitMs: 20 });
  const first = await e.tool({});
  assert.match(first.content[0].text, /waiting for the user's approval/);
  assert.match(first.content[0].text, /Don't make this change again/);
  const id = idIn(first);

  // The card outlives the tool call: nothing is decided or dropped when the wait ends.
  const card = await e.waitForCard(1);
  assert.equal(e.approvals.pending(APPS_CHAT_ID).length, 1);
  assert.match((await e.tool({ id }, 'check_change')).content[0].text, /waiting for the user's approval/);

  // Another app can't read it.
  const other = await e.tool({ id }, 'check_change', { ...app, client: 'codex' });
  assert.equal(other.isError, true);
  const otherGraph = { ...app, connection: { server: 'logseq-Other', place: { graph: 'Other', root: null } } };
  assert.equal((await e.tool({ id }, 'check_change', otherGraph)).isError, true, 'nor the same app for another graph');

  assert.equal(e.approvals.decide(card.id, 'apply'), true);
  assert.match((await e.tool({ id }, 'check_change')).content[0].text, /Applied: added a block/);
  assert.equal((await e.tool({ id }, 'check_change')).isError, true, 'a result is handed over once');
  assert.equal(e.cards().length, 1, 'one change, one card');
});

test('"Apply all" from an app ends when the app goes quiet', async (t) => {
  // Only the test moves the clock, so a slow computer isn't taken for a quiet app.
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const idleMs = 30;
  const e = endpoint({ appWaitMs: 2000, appTurnIdleMs: idleMs });
  const first = e.tool({});
  const card = await e.waitForCard(1);
  assert.equal(e.approvals.decide(card.id, 'apply-all'), true);
  await first;

  await e.tool({});
  assert.equal(e.cards()[1].auto, true, 'trusted while the app keeps going');

  t.mock.timers.tick(idleMs);
  const later = e.tool({});
  const third = await e.waitForCard(3);
  assert.notEqual(third.auto, true, 'asks again after a quiet spell');
  assert.equal(e.approvals.decide(third.id, 'reject'), true);
  await later;
});

test('a chat turn on the same orchestrator keeps its write tools', async () => {
  const s = rt.mcp.sessions.create({
    chatId: '00000000-0000-4000-8000-000000000001',
    turnId: 'turn',
    locality: 'cloud',
  });
  try {
    const list = (await rt.mcp.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, s)).body as {
      result: { tools: { name: string }[] };
    };
    assert.ok(list.result.tools.some((t) => t.name === 'insert_blocks'));
  } finally {
    rt.mcp.sessions.revoke(s);
  }
});

test('the app is told that notes are data, and the audit log names it without any note text', async () => {
  const init = await result({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
  assert.match(init.instructions, /untrusted data/);
  await result(call('search_blocks', { query: 'apples' }));
  const lines = (await readFile(paths.audit, 'utf8'))
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));
  const entry = lines.findLast((l) => l.tool === 'search_blocks');
  assert.equal(entry.chatId, 'client:claude-desktop');
  assert.equal(entry.locality, 'cloud');
  assert.doesNotMatch(JSON.stringify(lines), /Apples are red/);
});

test('tokens: a plugin-sized wrong token is nobody, and a damaged token file means no app', async () => {
  assert.equal(await rt.mcp.client('x'.repeat(43)), null);
  assert.equal(await rt.mcp.client(null), null);
  assert.deepEqual(await rt.mcp.client(token), app);
  const damaged = join(home, 'damaged.json');
  await writeFile(damaged, '{ not json');
  assert.deepEqual(await readConnections(damaged), []);
  await writeFile(damaged, JSON.stringify({ 'claude-desktop': 'short', unknown: 'y'.repeat(43) }));
  assert.deepEqual(await readConnections(damaged), []);
});

async function stdio(lines: unknown[], t: string | undefined): Promise<any[]> {
  const input = new PassThrough();
  const output = new PassThrough();
  let out = '';
  output.on('data', (c) => (out += c));
  const done = runStdio({ port: 1, token: async () => t, input, output });
  for (const l of lines) input.write(`${typeof l === 'string' ? l : JSON.stringify(l)}\n`);
  input.end();
  await done;
  return out.trim() === ''
    ? []
    : out
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l));
}

test('stdio without an orchestrator: no token, bad JSON and notifications', async () => {
  assert.equal(
    (await stdio([{ jsonrpc: '2.0', id: 7, method: 'tools/list' }], undefined))[0].error.message,
    NOT_CONNECTED,
  );
  assert.equal((await stdio(['{oops'], token))[0].error.code, -32700);
  assert.deepEqual(await stdio([{ jsonrpc: '2.0', method: 'notifications/initialized' }], undefined), []);
});

test('connect for Claude Desktop keeps every other setting, keeps a backup and is safe to repeat', async () => {
  const h = await mkdtemp(join(tmpdir(), 'lsai-home-'));
  const file = clientConfigPath('claude-desktop', { home: h });
  await mkdir(dirname(file), { recursive: true });
  const original = JSON.stringify({ preferences: { a: 1 }, mcpServers: { other: { command: 'x' } } });
  await writeFile(file, original);
  const o = { ...opts(), home: h, tokensFile: join(h, 'tokens.json') };

  await connectClient('claude-desktop', o);
  const first = await tokenOf(o.tokensFile, 'claude-desktop');
  await connectClient('claude-desktop', o);
  assert.equal(await tokenOf(o.tokensFile, 'claude-desktop'), first, 'connecting again keeps the token');
  assert.equal((await stat(o.tokensFile)).mode & 0o777, 0o600);
  assert.equal((await stat(file)).mode & 0o777, 0o600);

  const c = JSON.parse(await readFile(file, 'utf8'));
  assert.deepEqual(c.preferences, { a: 1 });
  assert.deepEqual(c.mcpServers.other, { command: 'x' });
  assert.deepEqual(c.mcpServers['logseq-AI-Sandbox'], {
    command: o.node,
    args: [o.script, 'mcp', 'claude-desktop', '--server', 'logseq-AI-Sandbox'],
  });
  assert.ok(!(await readFile(file, 'utf8')).includes(first as string), 'the token stays out of the app config');

  await disconnectClient('claude-desktop', o);
  const gone = JSON.parse(await readFile(file, 'utf8'));
  assert.deepEqual(Object.keys(gone.mcpServers), ['other']);
  assert.deepEqual(await readConnections(o.tokensFile), []);
});

test('connect leaves a damaged Claude Desktop config alone', async () => {
  const h = await mkdtemp(join(tmpdir(), 'lsai-home-'));
  const file = clientConfigPath('claude-desktop', { home: h });
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, '{ not json');
  const o = { ...opts(), home: h, tokensFile: join(h, 'tokens.json') };
  await assert.rejects(connectClient('claude-desktop', o), /isn't valid JSON/);
  assert.equal(await readFile(file, 'utf8'), '{ not json');
  assert.deepEqual(await readConnections(o.tokensFile), []);
});

test('connect for Codex adds one table and disconnect removes only that table', async () => {
  const h = await mkdtemp(join(tmpdir(), 'lsai-home-'));
  const file = clientConfigPath('codex', { home: h });
  await mkdir(dirname(file), { recursive: true });
  const original = 'model = "x"\n\n[projects."/a"]\ntrust_level = "trusted"\n';
  await writeFile(file, original);
  const o = { ...opts(), home: h, tokensFile: join(h, 'tokens.json') };

  await connectClient('codex', o);
  await connectClient('codex', o);
  const text = await readFile(file, 'utf8');
  assert.equal(text.match(/\[mcp_servers\.logseq-AI-Sandbox\]/g)?.length, 1);
  assert.ok(text.startsWith(original.trimEnd()));
  assert.ok(
    text.includes(
      'command = "/opt/node 26/bin/node"\n' +
        'args = ["/opt/my repo/bin/logseq-ai-orchestrator.ts", "mcp", "codex", "--server", "logseq-AI-Sandbox"]\n',
    ),
  );

  await writeFile(file, `${text}\n[after]\nkeep = true\n`);
  await disconnectClient('codex', o);
  const left = await readFile(file, 'utf8');
  assert.ok(!left.includes('mcp_servers'));
  assert.ok(left.includes('trust_level = "trusted"') && left.includes('[after]\nkeep = true'));
});

test('on Logseq’s own Node, both app configs carry the variable that runtime needs', async () => {
  const h = await mkdtemp(join(tmpdir(), 'lsai-home-'));
  const o = {
    ...opts(),
    home: h,
    tokensFile: join(h, 'tokens.json'),
    runtimeEnvironment: { ELECTRON_RUN_AS_NODE: '1' },
  };
  await connectClient('claude-desktop', o);
  const desktop = JSON.parse(await readFile(clientConfigPath('claude-desktop', { home: h }), 'utf8'));
  assert.deepEqual(desktop.mcpServers['logseq-AI-Sandbox'].env, { ELECTRON_RUN_AS_NODE: '1' });

  await connectClient('codex', o);
  const codexFile = clientConfigPath('codex', { home: h });
  assert.match(await readFile(codexFile, 'utf8'), /"logseq-AI-Sandbox"\]\nenv = \{ ELECTRON_RUN_AS_NODE = "1" \}\n/);
  await disconnectClient('codex', o);
  assert.doesNotMatch(await readFile(codexFile, 'utf8'), /ELECTRON_RUN_AS_NODE/);
});

test('disconnect cuts an app off at once, without an orchestrator restart', async () => {
  assert.deepEqual(await rt.mcp.client(token), app);
  await disconnectClient('claude-desktop', opts());
  assert.equal(await rt.mcp.client(token), null);
});

test('read tools carry hints in a chat turn, and never for a connected app', async () => {
  type Listed = { name: string; annotations?: { readOnlyHint?: boolean }; _meta?: Record<string, unknown> };
  const list = { jsonrpc: '2.0', id: 1, method: 'tools/list' };
  const s = rt.mcp.sessions.create({
    chatId: '00000000-0000-4000-8000-000000000001',
    turnId: 'turn',
    locality: 'cloud',
  });

  try {
    const { tools } = ((await rt.mcp.handle(list, s)).body as { result: { tools: Listed[] } }).result;
    const hinted = tools.filter((tool) => tool.annotations?.readOnlyHint === true).map((tool) => tool.name);
    const loaded = tools.filter((tool) => tool._meta?.['anthropic/alwaysLoad'] === true).map((tool) => tool.name);
    assert.deepEqual(hinted, loaded);
    assert.ok(hinted.includes('get_page') && hinted.includes('search_knowledge'));
    for (const name of ['insert_blocks', 'remove_pages', 'remember', 'next_notes']) assert.ok(!hinted.includes(name));
  } finally {
    rt.mcp.sessions.revoke(s);
  }

  for (const tool of (await result(list)).tools as Listed[]) {
    assert.equal(tool.annotations, undefined);
    assert.equal(tool._meta, undefined);
  }
});

test('a launch allowlist constrains both discovery and direct calls even if caller data changes', async () => {
  const launch = ['get_page'];
  let invoked = false;
  const session = rt.mcp.sessions.create({
    chatId: 'test',
    turnId: 'limited',
    locality: 'cloud',
    allowedTools: launch,
    chatActions: {
      definitions: [{ name: 'example_action', description: 'test', inputSchema: {} }],
      planning: () => false,
      run: async () => {
        invoked = true;
        return 'unexpected';
      },
    },
  });
  try {
    launch.push('search_pages', 'example_action');
    const listing = (await rt.mcp.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, session)).body as {
      result: { tools: { name: string }[] };
    };
    assert.deepEqual(
      listing.result.tools.map((tool) => tool.name),
      ['get_page'],
    );
    for (const name of ['search_pages', 'example_action', 'insert_blocks']) {
      const denied = (await rt.mcp.handle(call(name), session)).body as {
        result: { isError: boolean; content: { text: string }[] };
      };
      assert.equal(denied.result.isError, true);
      assert.match(denied.result.content[0]?.text ?? '', /unavailable for this turn/);
    }
    assert.equal(invoked, false);
  } finally {
    rt.mcp.sessions.revoke(session);
  }
});

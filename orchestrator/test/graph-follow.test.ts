import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRuntime } from '../src/application/orchestrator-runtime/index.ts';
import type { Graph, Runtime } from '../src/application/orchestrator-runtime/index.ts';
import { loadOrCreateTokens } from '../src/security/token-authentication/index.ts';
import type { Tokens } from '../src/security/token-authentication/index.ts';
import {
  dataPaths,
  defaultConfig,
  ensureDataDirs,
  mergeConfig,
} from '../src/configuration/orchestrator-configuration/index.ts';
import { GraphReader } from '../src/graph/graph-reader/index.ts';
import { APPS_CHAT_ID } from '../src/mcp/client-connections/index.ts';
import { shutdown } from '../src/http/orchestrator-http-server/index.ts';
import { Policy } from '../src/policy/privacy-policy/index.ts';
import { autoApproveFrom, Settings } from '../src/configuration/orchestrator-settings/index.ts';
import type { CliRequest } from '../src/tools/logseq-cli/index.ts';
import { LogseqCli } from '../src/tools/logseq-cli/index.ts';
import { GraphGuard, readTools } from '../src/tools/graph-read-tools.ts';
import type { ToolContext, ToolDef } from '../src/tools/tool-contracts/index.ts';
import { writeTools } from '../src/tools/graph-write-tools/index.ts';
import { AI_ACCESS, FakeLogseq } from './fixtures/fake-graph.ts';

/** What `server list` says, as [graph, owner] pairs. The owner is the app unless given. */
function listing(open: readonly (string | [string, string])[]): { ok: boolean; json: unknown } {
  const servers = open.map((s) =>
    typeof s === 'string' ? { graph: s, 'owner-source': 'electron' } : { graph: s[0], 'owner-source': s[1] },
  );
  return { ok: true, json: { data: { servers } } };
}

function guardOn(open: { now: (string | [string, string])[] }): GraphGuard {
  return new GraphGuard({ graph: 'AI Sandbox', serverList: async () => listing(open.now), ttlMs: 0 });
}

test('the orchestrator never moves by itself, whatever else is open', async () => {
  const open = { now: ['Other', 'AI Sandbox'] as (string | [string, string])[] };
  const moves: string[] = [];
  const guard = new GraphGuard({
    graph: 'AI Sandbox',
    serverList: async () => listing(open.now),
    ttlMs: 0,
    registered: async (name) => name === 'AI Sandbox',
  });
  guard.onMove((g) => moves.push(g));
  await guard.ensureGraphOpen();
  open.now = ['Other'];
  await guard.ensureGraphOpen();
  await guard.refresh();
  assert.equal(guard.graph, 'AI Sandbox', 'its window was closed: the command still opens the graph itself');
  open.now = [];
  await guard.ensureGraphOpen();
  assert.deepEqual(moves, []);
});

test('a graph that is gone is refused, not swapped for the one that is open', async () => {
  const open = { now: ['Other'] as (string | [string, string])[] };
  const guard = guardOn(open);
  await assert.rejects(guard.ensureGraphOpen(), /could not find the selected database/);
  assert.equal(guard.graph, 'AI Sandbox');
});

test('when the window goes to a graph that Logseq cannot confirm yet, the old one is not used either', async () => {
  let answers: boolean | null = null;
  const moves: string[] = [];
  const guard = new GraphGuard({
    graph: 'Demo',
    serverList: async () => listing(['Demo']),
    registered: async () => answers,
  });
  guard.onMove((g) => moves.push(g));
  await guard.ensureGraphOpen();
  await assert.rejects(guard.followActiveGraph('Work', '/second'), /took too long/);
  await assert.rejects(guard.ensureGraphOpen(), /took too long/, 'a change would land in the graph the window left');
  answers = true;
  await guard.ensureGraphOpen();
  assert.deepEqual([guard.graph, guard.root, moves], ['Work', '/second', ['Work']], 'it gets there by itself');
});

test('a plugin can pin a request to one specific graph the app already serves', async () => {
  const open = { now: ['Other', 'AI Sandbox'] as (string | [string, string])[] };
  const guard = guardOn(open);
  const moves: string[] = [];
  guard.onMove((graph) => moves.push(graph));
  await guard.selectOpenGraph('Other');
  assert.equal(guard.graph, 'Other');
  assert.deepEqual(moves, ['Other']);
  await assert.rejects(guard.selectOpenGraph('Closed'), /could not find the selected database/);
  assert.equal(guard.graph, 'Other');
});

test('a graph of the same name in another data folder is another graph', async () => {
  const folders: Record<string, string[]> = { default: ['Demo'], '/second': ['Demo'] };
  const guard = new GraphGuard({
    graph: 'Demo',
    serverList: async (root) => listing(folders[root ?? 'default'] ?? []),
    ttlMs: 0,
  });
  const moves: (string | null)[] = [];
  guard.onMove(() => moves.push(guard.root));
  await guard.selectOpenGraph('Demo', '/second');
  await guard.ensureGraphOpen();
  await guard.selectOpenGraph('Demo');
  assert.deepEqual([guard.graph, guard.root, moves], ['Demo', '/second', ['/second']], 'a name alone keeps the folder');

  folders['/second'] = [];
  await assert.rejects(
    guard.ensureGraphOpen(),
    /could not find/,
    'the other app has a graph of this name: not this one',
  );
  assert.deepEqual([guard.graph, guard.root], ['Demo', '/second']);
});

test('a Logseq that does not answer is told apart from a graph that is not there', async () => {
  const guard = new GraphGuard({
    graph: 'Demo',
    serverList: async () => ({ ok: false, json: null }),
    ttlMs: 0,
    registered: async () => null,
  });
  await assert.rejects(guard.ensureGraphOpen(), /took too long to answer\. Try again in a minute/);
});

test('reads continue with a CLI worker', async () => {
  const open = { now: [['AI Sandbox', 'cli']] as [string, string][] };
  const guard = guardOn(open);
  await guard.ensureGraphOpen();
  open.now = [['Unrelated', 'cli']];
  await assert.rejects(guard.refresh(), /could not find/);
  assert.equal(guard.graph, 'AI Sandbox');
});

test('a registered database needs no running server and stays selected through discovery outages', async () => {
  const guard = new GraphGuard({
    graph: 'Logseq DB',
    ttlMs: 0,
    serverList: async () => ({ ok: false, json: null }),
    registered: async (name) => name === 'Logseq DB',
  });
  await guard.ensureGraphOpen();
  await guard.selectOpenGraph('Logseq DB');
  await assert.rejects(guard.selectOpenGraph('Missing'), /could not find/);
  assert.equal(guard.graph, 'Logseq DB');
});
test('with no graph configured it still refuses', async () => {
  const guard = new GraphGuard({ graph: null, serverList: async () => listing(['Logseq DB']) });
  await assert.rejects(guard.ensureGraphOpen(), /Set "graph"/);
});

test('a look is remembered for a moment, and refresh looks anyway', async () => {
  let looks = 0;
  const serverList = async () => {
    looks += 1;
    return listing(['AI Sandbox']);
  };
  const guard = new GraphGuard({ graph: 'AI Sandbox', serverList, ttlMs: 60_000 });
  await guard.ensureGraphOpen();
  await guard.ensureGraphOpen();
  assert.equal(looks, 1);
  await guard.refresh();
  assert.equal(looks, 2);
});

test('verified selections share the cache until expiry, including concurrent requests', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  let calls = 0;
  const guard = new GraphGuard({
    graph: 'AI Sandbox',
    serverList: async () => {
      calls++;
      return listing(['AI Sandbox', 'Other']);
    },
  });
  await Promise.all([
    guard.followActiveGraph('AI Sandbox'),
    guard.followActiveGraph(),
    guard.followActiveGraph('AI Sandbox'),
  ]);
  assert.equal(calls, 1);
  t.mock.timers.tick(9999);
  await guard.followActiveGraph('AI Sandbox');
  assert.equal(calls, 1);
  t.mock.timers.tick(1);
  await guard.followActiveGraph();
  assert.equal(calls, 2, 'hits do not extend the ten-second window');
  await guard.followActiveGraph('Other');
  assert.equal(guard.graph, 'Other');
  await guard.followActiveGraph('Other', '/second');
  assert.equal(guard.root, '/second');
  await guard.followActiveGraph('Other');
  assert.equal(calls, 4, 'the same name in a different folder must be checked');
  await assert.rejects(guard.followActiveGraph('Missing'));
  await guard.followActiveGraph('Other');
  assert.equal(calls, 6, 'a failed switch invalidates the cached selection');
  await guard.refresh();
  assert.equal(calls, 7, 'explicit refresh always checks');
});

/** Two fake graphs. The second has its own ident for ai-access, as a real second graph does. */
function twoGraphs(opts: { aiTag?: boolean } = {}) {
  const a = new FakeLogseq();
  const b = new FakeLogseq({ graph: 'Other', ...(opts.aiTag === false ? { aiTag: false } : {}) });
  const other = 'user.property/ai-access-OTHER';
  (b.byId.get(196) as { ident: string }).ident = other;
  for (const e of b.byId.values()) {
    if (e.props?.[AI_ACCESS] === undefined) continue;
    e.props[other] = e.props[AI_ACCESS];
    delete e.props[AI_ACCESS];
  }
  const run = (req: CliRequest) => (req.graph === 'Other' ? b : a).run(req);
  const guard = guardOn({ now: ['AI Sandbox', 'Other'] });
  const reader = new GraphReader({ run, graph: 'AI Sandbox' });
  guard.onMove((g) => reader.useGraph(g));
  /** The window opens the other graph. */
  const goToOther = (): Promise<void> => guard.followActiveGraph('Other');
  return { a, b, run, goToOther, guard, reader };
}

test('a private note on the new graph stays hidden after the switch', async () => {
  const g = twoGraphs();
  const tools = readTools({
    reader: g.reader,
    policy: new Policy({ deny: [], allow: [] }),
    ensureGraph: () => g.guard.ensureGraphOpen(),
  });
  const page = tools.find((t) => t.name === 'get_page') as ToolDef;
  const read = async (): Promise<string> => (await page.run({ title: 'AI Test' }, { locality: 'cloud' })).text;
  assert.doesNotMatch(await read(), /Totally secret/);
  await g.goToOther();
  const text = await read();
  assert.match(text, /Apples are red/);
  assert.doesNotMatch(text, /Totally secret/, 'ai-access has another ident here, and must still be found');
  assert.ok(
    g.b.calls.some((c) => c.graph === 'Other'),
    'reads go to the new graph',
  );
});

function ctx(onCard?: () => Promise<void>) {
  const outcomes: string[] = [];
  const c: ToolContext = {
    locality: 'local',
    chatId: 'c',
    turnId: 't',
    approve: async (req) => {
      await onCard?.();
      return {
        view: { ...req, id: 'a', chatId: 'c', turnId: 't', createdAt: 0 },
        decision: { decision: 'apply', reason: 'user' },
      };
    },
    resolved: (_v, outcome, detail) => outcomes.push(`${outcome}:${detail}`),
  };
  return { c, outcomes };
}

async function writesOn(g: ReturnType<typeof twoGraphs>, writeGraphs: string[]): Promise<ToolDef> {
  const { guard } = g;
  const tools = writeTools({
    run: g.run,
    reader: g.reader,
    policy: new Policy({ deny: [], allow: [] }),
    ensureGraph: () => guard.ensureGraphOpen(),
    get graph() {
      return guard.graph;
    },
    writeGraphs,
    runDir: await mkdtemp(join(tmpdir(), 'lsai-follow-')),
  });
  return tools.find((t) => t.name === 'insert_blocks') as ToolDef;
}

test("writes stay off on a graph that isn't in writeGraphs", async () => {
  const g = twoGraphs();
  const insert = await writesOn(g, ['AI Sandbox']);
  await g.goToOther();
  await assert.rejects(
    insert.run({ page: 'AI Test', markdown: '- x' }, ctx().c),
    /Writes are turned off for the graph "Other"/,
  );
  assert.equal(g.b.writes.length, 0);
});

test("a card from one graph isn't applied once Logseq has moved on", async () => {
  const g = twoGraphs();
  const insert = await writesOn(g, ['AI Sandbox', 'Other']);
  const { c, outcomes } = ctx(g.goToOther);
  const out = await insert.run({ page: 'AI Test', markdown: '- x' }, c);
  assert.match(out.text, /nothing was changed in "AI Sandbox"/);
  assert.equal(g.a.writes.length, 0);
  assert.equal(g.b.writes.length, 0);
  assert.match(String(outcomes), /failed/);
});

test("a connected app's card names the graph it changes", async () => {
  const g = twoGraphs();
  const insert = await writesOn(g, ['AI Sandbox']);
  const targets: string[] = [];
  const { c } = ctx();
  const { approve } = c;
  const seen: ToolContext = {
    ...c,
    approve: async (request) => {
      targets.push(request.target);
      return (approve as NonNullable<typeof approve>)(request);
    },
  };
  await insert.run({ page: 'AI Test', markdown: '- x' }, seen);
  await insert.run({ page: 'AI Test', markdown: '- y' }, { ...seen, client: 'claude-desktop' });
  assert.deepEqual(targets, ['page "AI Test", at the end', 'graph "AI Sandbox", page "AI Test", at the end']);
});

test('the #ai tag is checked on each graph', async () => {
  const g = twoGraphs({ aiTag: false });
  const insert = await writesOn(g, ['AI Sandbox', 'Other']);
  await insert.run({ page: 'AI Test', markdown: '- on the first' }, ctx().c);
  await g.goToOther();
  await insert.run({ page: 'AI Test', markdown: '- on the second' }, ctx().c);
  assert.ok(
    [...g.b.byId.values()].some((e) => e.title === 'ai' && e.ident?.startsWith('user.class/')),
    'it was created there',
  );
});

test("Auto-approve boxes belong to their graph, and config's defaults too", async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'lsai-follow-')), 'settings.json');
  const defaults: Record<string, 'all'> = { 'AI Sandbox': 'all' };
  const s = new Settings({
    file,
    graph: 'AI Sandbox',
    fallback: (g) => autoApproveFrom(g !== null ? (defaults[g] ?? 'none') : 'none'),
  });
  assert.equal((await s.autoApprove()).deletes, true);
  s.graph = 'Logseq DB';
  assert.deepEqual(await s.autoApprove(), { writes: false, edits: false, deletes: false });
});

let rt: Runtime;
let tokens: Tokens;
let port: number;
let serverLookups = 0;
const open = { now: ['AI Sandbox', 'Logseq DB'] as (string | [string, string])[] };

before(async () => {
  const paths = dataPaths(await mkdtemp(join(tmpdir(), 'lsai-follow-')));
  await ensureDataDirs(paths);
  tokens = await loadOrCreateTokens(paths.tokens);
  const config = mergeConfig(defaultConfig(), {
    graph: 'AI Sandbox',
    writeGraphs: ['AI Sandbox'],
    autoApply: { 'AI Sandbox': 'all' },
    claudeBin: fileURLToPath(new URL('./fixtures/fake-claude.mjs', import.meta.url)),
  });
  const fake = new FakeLogseq();
  const reader = new GraphReader({ run: fake.run, graph: 'AI Sandbox' });
  const policy = new Policy({ deny: [], allow: [] });
  const guard = new GraphGuard({
    graph: 'AI Sandbox',
    serverList: async () => {
      serverLookups++;
      return listing(open.now);
    },
    ttlMs: 60_000,
  });
  const cli = new LogseqCli({ bin: '/bin/false', writeGraphs: [], timeoutMs: 1000, concurrency: 1 });
  const graph: Graph = {
    cli,
    reader,
    policy,
    guard,
    tools: readTools({ reader, policy, ensureGraph: () => guard.ensureGraphOpen() }),
  };
  rt = await createRuntime({
    config,
    paths,
    tokens,
    graph,
    secrets: { has: async () => false, get: async () => null },
  });
  port = await rt.listen(0);
});

after(async () => {
  await shutdown(rt.server);
});

function http(method: string, path: string, token: string, body?: unknown): Promise<{ status: number; json: any }> {
  const text = body === undefined ? '' : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port,
        method,
        path,
        headers: {
          authorization: `Bearer ${token}`,
          ...(body === undefined
            ? {}
            : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) }),
        },
      },
      (res) => {
        let out = '';
        res.on('data', (c) => (out += c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, json: out ? JSON.parse(out) : null }));
      },
    );
    req.on('error', reject);
    req.end(text);
  });
}

const select = (graph: string) => http('POST', '/v1/active-graph', tokens.plugin, { graph });

test('switching stops what was running on the old graph and rejects its cards', async () => {
  await select('AI Sandbox');
  const chat = await rt.store.create('slow');
  const seen: { type: string; data: Record<string, unknown> }[] = [];
  rt.turns.eventLog(chat.id).subscribe((e) => seen.push(e));
  const { done } = await rt.turns.start(chat.id, {
    text: 'FAKE:hang',
    providerId: 'claude',
    model: 'sonnet',
    effort: 'auto',
    contextUuids: [],
  });
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(rt.turns.isBusy(chat.id), true);
  const card = rt.approvals.request(APPS_CHAT_ID, 'turn', {
    tool: 'insert_blocks',
    title: 'From an app',
    target: 'x',
    body: { kind: 'text', text: 'x' },
    warnings: [],
  });

  await select('Logseq DB');
  await done;
  assert.equal(
    seen.find((e) => e.type === 'turn.end')?.data.stopReason,
    'cancelled',
    'it was stopped, not left to finish',
  );
  assert.ok(seen.some((e) => e.type === 'notice' && /Logseq moved to "Logseq DB"/.test(String(e.data.message))));
  assert.equal((await card).decision.decision, 'reject');
  await select('AI Sandbox');
});

test("the settings follow at once, and what you tick lands on the graph you're looking at", async () => {
  const first = (await http('GET', '/v1/settings', tokens.plugin)).json;
  assert.equal(first.graph, 'AI Sandbox');
  assert.equal(first.writable, true);
  assert.equal(first.autoApprove.deletes, true, 'from config.json, for this graph');

  await select('Logseq DB');
  const moved = (await http('GET', '/v1/settings', tokens.plugin)).json;
  assert.equal(moved.graph, 'Logseq DB');
  assert.equal(moved.writable, false, 'writes stay limited to writeGraphs');
  assert.deepEqual(
    moved.autoApprove,
    { writes: false, edits: false, deletes: false },
    "the sandbox's boxes don't come along",
  );

  await http('POST', '/v1/settings', tokens.plugin, { autoApprove: { writes: true, edits: false, deletes: false } });
  await select('AI Sandbox');
  assert.equal(
    (await http('GET', '/v1/settings', tokens.plugin)).json.autoApprove.writes,
    true,
    'config.json default, still',
  );
  assert.equal(
    (await http('GET', '/v1/settings', tokens.plugin)).json.autoApprove.deletes,
    true,
    'and untouched by the other graph',
  );
  open.now = [];
  assert.equal(
    (await http('GET', '/v1/settings', tokens.plugin)).status,
    200,
    'with nothing open the page still loads',
  );
  open.now = ['AI Sandbox', 'Logseq DB'];
});

test('plugin selects the exact open graph and app context only exposes matching page IDs', async () => {
  const pages = () => http('GET', '/v1/page-context', tokens.plugin);
  const main = '11111111-1111-4111-8111-111111111111';
  const sidebar = [{ uuid: '22222222-2222-4222-8222-222222222222', collapsed: false }];
  assert.equal((await select('Logseq DB')).status, 200);
  assert.equal((await select('Missing')).status, 409);
  assert.equal(
    (
      await http('POST', '/v1/page-context', tokens.plugin, {
        graph: 'Logseq DB',
        main,
        sidebar: [{ ...sidebar[0], title: 'never forwarded' }],
      })
    ).status,
    200,
  );
  assert.deepEqual((await pages()).json, { main, sidebar });
  assert.equal((await select('AI Sandbox')).status, 200);
  assert.deepEqual((await pages()).json, { main: null, sidebar: [] });
});

test('active graph and plugin settings reuse discovery until Logseq switches graphs', async () => {
  await select('AI Sandbox');
  const before = serverLookups;
  await select('AI Sandbox');
  assert.equal((await http('GET', '/v1/settings', tokens.plugin)).json.graph, 'AI Sandbox');
  assert.equal((await http('POST', '/v1/settings', tokens.plugin, { workerWeb: false })).status, 200);
  assert.equal(serverLookups, before);
  assert.equal((await select('Logseq DB')).status, 200);
  const moved = (await http('GET', '/v1/settings', tokens.plugin)).json;
  assert.equal(moved.graph, 'Logseq DB');
  assert.equal(moved.writable, false);
  assert.equal(serverLookups, before + 1);
});

test('a pending discovery cannot overwrite a newer plugin graph selection', async () => {
  const first = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  let calls = 0;
  const guard = new GraphGuard({
    graph: 'AI Sandbox',
    serverList: async () => {
      if (++calls === 1) {
        started.resolve();
        await first.promise;
      }
      return listing(['AI Sandbox', 'Other']);
    },
  });
  const old = guard.followActiveGraph('AI Sandbox');
  await started.promise;
  const next = guard.followActiveGraph('Other');
  const settings = guard.followActiveGraph();
  first.resolve();
  await Promise.all([old, next, settings]);
  assert.equal(guard.graph, 'Other');
  assert.equal(calls, 2);
});

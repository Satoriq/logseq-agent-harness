import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openProjectTool } from '../../core/src/projects/open-project.ts';
import { ProjectScopes } from '../../core/src/projects/project-scopes.ts';
import { readTools } from '../../core/src/tools/graph-read-tools.ts';
import type { AppAccess } from '../../core/src/contracts/orchestrator-settings.ts';
import type { ApprovalRequest } from '../src/approvals/approval-queue/index.ts';
import { EventLog } from '../src/chats/chat-event-log/index.ts';
import { McpEndpoint } from '../src/mcp/mcp-endpoint/index.ts';
import { AuditLog } from '../src/observability/audit-log/index.ts';
import { connectCommand } from '../src/projects/connect-command.ts';
import { ProjectConnections } from '../src/projects/project-connections.ts';
import { writeTools } from '../src/tools/graph-write-tools/index.ts';
import type { ToolContext } from '../src/tools/tool-contracts/index.ts';
import { ToolRunner } from '../src/tools/tool-runner/index.ts';
import { CAR, fullGraph, GARDEN, GOALS, PEOPLE, uuid } from './fixtures/project-graph.ts';

const ALLOW_ALL: AppAccess = { add: true, edit: true, delete: true, import: true };
const temporaryFolder = (): Promise<string> => mkdtemp(join(tmpdir(), 'lsai-project-apps-'));

/** A Claude Code connection tied to "Garden", with the real read and write tools behind the MCP endpoint. */
async function connection({ isLimited = true, shown = 'AI Sandbox' } = {}) {
  const graph = fullGraph();
  const { logseq, dependencies } = graph;
  graph.put(713, 'secret salary', { page: PEOPLE, parent: PEOPLE, order: 'a1' });
  const scopes = new ProjectScopes(dependencies);
  const folder = await temporaryFolder();
  const connections = new ProjectConnections(join(folder, 'projects.json'));
  await connections.connect(uuid(GARDEN), 'claude-code', 'AI Sandbox');
  if (!isLimited) await connections.save(uuid(GARDEN), 'AI Sandbox', { isLimited });

  const events = new EventLog('e');
  const cards: ApprovalRequest[] = [];
  const runner = new ToolRunner({
    tools: [
      ...readTools(dependencies),
      openProjectTool(dependencies),
      ...writeTools({
        ...dependencies,
        ...{ run: logseq.run, graph: 'AI Sandbox', writeGraphs: ['AI Sandbox'], runDir: folder },
        appAccess: async () => ALLOW_ALL,
        aiTagEnabled: async () => false,
        onApplied: () => scopes.forget(),
      }),
    ],
    audit: new AuditLog(join(folder, 'audit.jsonl')),
    events: () => events,
    approvals: {
      request: async (chatId, turnId, card) => {
        cards.push(card);
        const isAuto = card.auto === true && card.alwaysAsk !== true;
        return {
          view: { ...card, id: 'a', chatId, turnId, createdAt: 0 },
          decision: { decision: isAuto ? 'apply' : 'reject', reason: isAuto ? 'auto' : 'user' },
        };
      },
      resolved: () => {},
      progress: () => {},
      endTurn: () => {},
    },
  });
  const mcp = new McpEndpoint({
    runner,
    termsAccepted: async () => true,
    projects: {
      projectOf: (token) => connections.projectOf(token),
      openGraph: async () => shown,
      limitTo: (id) => scopes.access({ uuid: id, locality: 'cloud' }, true),
    },
  });
  const client = await mcp.client((await connections.token(uuid(GARDEN), 'claude-code')) as string);
  assert.ok(client);

  const ask = async (method: string, params: unknown = {}): Promise<any> =>
    ((await mcp.handle({ jsonrpc: '2.0', id: 1, method, params }, client)).body as { result: unknown }).result;
  const call = async (name: string, args: Record<string, unknown> = {}): Promise<string> =>
    (await ask('tools/call', { name, arguments: args })).content[0].text;
  return { ...graph, ask, call, cards, client, connections };
}

test('Claude Code of one project never gets a note from outside it, whichever tool it uses', async () => {
  const { ask, call } = await connection();
  const names = ((await ask('tools/list')).tools as { name: string }[]).map(({ name }) => name);
  assert.ok(names.includes('open_project') && names.includes('insert_blocks'));
  for (const wide of ['list_tags', 'list_properties', 'search_tags', 'create_tag', 'create_property', 'query_graph']) {
    assert.ok(!names.includes(wide), wide);
    assert.match(await call(wide), /unknown tool/);
  }

  const calls: [string, Record<string, unknown>][] = [
    ['search_blocks', { query: 'compost' }],
    ['search_blocks', { query: 'salary' }],
    ['search_pages', { query: 'People' }],
    ['search_pages', { query: 'Car' }],
    ['get_page', { title: 'People' }],
    ['get_page', { title: 'Car' }],
    ['get_page', { title: 'AI Projects' }],
    ['get_block', { uuid: uuid(712) }],
    ['get_block', { uuid: uuid(722) }],
    ['get_backlinks', { title: 'People' }],
    ['get_backlinks', { title: 'Garden' }],
    ['list_pages', {}],
    ['list_tasks', {}],
    ['open_project', { project: 'Car' }],
  ];
  for (const [name, args] of calls) {
    const text = await call(name, args);
    assert.doesNotMatch(text, /at work|salary|compost price|Apples|\bCar\b(?!")/, `${name} ${JSON.stringify(args)}`);
  }

  assert.match(await call('search_blocks', { query: 'compost' }), /compost is acid/);
  assert.match(await call('get_page', { title: 'Soil test' }), /compost is acid/);
  assert.match(await call('get_page', { title: 'People' }), /No page/);
});

test('open_project gives the brief and the user’s instructions, one part in full, and lists projects when none is set', async () => {
  const { ask, call, dependencies } = await connection();
  assert.match((await ask('initialize')).instructions, /belongs to one of the user's projects/);
  const brief = await call('open_project');
  assert.match(brief, /# Garden/);
  assert.match(brief, /Which compost\?/);
  assert.ok(brief.indexOf('</notes>') < brief.indexOf('Answer in two sentences'), 'instructions are not note data');
  assert.match(await call('open_project', { part: 'current state' }), /Two rows of tomatoes/);
  assert.match(await call('open_project', { part: 'Budget' }), /no part "Budget"/);

  const context: ToolContext = { locality: 'cloud', client: 'codex' };
  const tool = openProjectTool(dependencies);
  assert.match((await tool.run({}, context)).text, /- Garden\n- Car/);
  const other = await tool.run({ project: 'Garden' }, context);
  assert.equal(other.guide, undefined, 'instructions count only for the project of the connection');
});

test('a project is only reachable while Logseq shows its graph', async () => {
  const { call } = await connection({ shown: 'Other' });
  const text = await call('open_project');
  assert.match(text, /another graph/);
  assert.doesNotMatch(text, /compost/);
});

test('without the limit the connection reads and changes everything the privacy rules allow', async () => {
  const { ask, call } = await connection({ isLimited: false });
  assert.match(await call('get_page', { title: 'People' }), /compost at work/);
  assert.match(await call('open_project'), /# Garden/);
  assert.ok(((await ask('tools/list')).tools as { name: string }[]).some(({ name }) => name === 'list_tags'));
});

test('a limited connection changes only its project, and a new page joins the project', async () => {
  const { call, logseq } = await connection();
  assert.match(await call('insert_blocks', { page: 'People', markdown: '- x' }), /No page named/);
  assert.match(await call('insert_blocks', { page: 'AI Projects', markdown: '- x' }), /No page named/);
  assert.match(await call('update_blocks', { edits: [{ uuid: uuid(712), content: 'x' }] }), /No block/);
  assert.match(await call('remove_blocks', { uuids: [uuid(722)] }), /No block/);
  assert.match(await call('move_blocks', { moves: [{ uuid: uuid(621), page: 'People' }] }), /No page named/);
  assert.match(await call('insert_blocks', { parent_uuid: uuid(GOALS), markdown: '- Beans too' }), /^Applied/);

  assert.match(await call('create_page', { title: 'Tool list' }), /^Applied/);
  const link = [...logseq.byId.values()].find(({ title }) => title === '[[Tool list]]');
  assert.equal(link?.parent, 730, 'the page is listed under "Pages"');
});

test('an app cannot widen its own limit without a card, even on Allow', async () => {
  const { call, cards } = await connection();
  for (const [name, args] of [
    ['insert_blocks', { parent_uuid: uuid(730), markdown: '- [[People]]' }],
    ['insert_blocks', { page: 'Garden', markdown: '- Pages\n  - [[People]]' }],
    ['insert_blocks', { page: 'Garden', markdown: '- ## Sub-projects:\n  - [[Car]]' }],
    ['insert_blocks', { page: 'Garden', markdown: '- TODO Pages\n  - [[People]]' }],
    ['insert_blocks', { page: 'Garden', markdown: '- 1. Pages\n  - [[People]]' }],
    ['insert_blocks', { page: 'Garden', markdown: '- [ ] Pages\n  - [[People]]' }],
    ['update_blocks', { edits: [{ uuid: uuid(731), content: '[[People]]' }] }],
    ['update_blocks', { edits: [{ uuid: uuid(GOALS), content: 'Pages' }] }],
    ['move_blocks', { moves: [{ uuid: uuid(732), parent_uuid: uuid(730) }] }],
  ] as const) {
    assert.match(await call(name, args), /rejected/i, `${name} ${JSON.stringify(args)}`);
    assert.match(cards.at(-1)?.warnings.join() ?? '', /what belongs to the project/);
  }
});

test('each project has its own token; the file keeps settings, and a removed one is cut off at once', async () => {
  const file = join(await temporaryFolder(), 'projects.json');
  const connections = new ProjectConnections(file);
  assert.deepEqual(await connections.settings(uuid(CAR)), {
    ...{ isLimited: true, savedChats: 'project' },
    connected: { 'claude-code': false, codex: false },
  });
  await Promise.all([
    connections.connect(uuid(GARDEN), 'claude-code', 'A'),
    connections.connect(uuid(CAR), 'claude-code', 'B'),
  ]);
  const token = (await connections.token(uuid(GARDEN), 'claude-code')) as string;
  assert.notEqual(token, await connections.token(uuid(CAR), 'claude-code'));
  const garden = { uuid: uuid(GARDEN), graph: 'A', isLimited: true };
  assert.deepEqual(await connections.projectOf(token), { app: 'claude-code', project: garden });
  await connections.connect(uuid(GARDEN), 'codex', 'A');
  const codexToken = (await connections.token(uuid(GARDEN), 'codex')) as string;
  assert.deepEqual(await connections.projectOf(codexToken), { app: 'codex', project: garden });

  await connections.save(uuid(GARDEN), 'A', { savedChats: 'unassigned' });
  await connections.disconnect(uuid(GARDEN), 'claude-code');
  assert.equal(await connections.projectOf(token), null);
  assert.equal((await connections.projectOf(codexToken))?.app, 'codex', 'the other app stays connected');
  assert.equal((await connections.settings(uuid(GARDEN))).savedChats, 'unassigned');
  await connections.remove(uuid(CAR));
  assert.doesNotMatch(await readFile(file, 'utf8'), new RegExp(uuid(CAR)));
});

test('the old switch for saved chats still counts, and an unclear value shares nothing', async () => {
  const file = join(await temporaryFolder(), 'projects.json');
  const scopeOf = async (stored: Record<string, unknown>) => {
    await writeFile(file, JSON.stringify({ [uuid(GARDEN)]: { graph: 'A', ...stored } }));
    return (await new ProjectConnections(file).settings(uuid(GARDEN))).savedChats;
  };
  assert.equal(await scopeOf({}), 'project');
  assert.equal(await scopeOf({ readsChats: true }), 'project');
  assert.equal(await scopeOf({ readsChats: false }), 'none');
  assert.equal(await scopeOf({ savedChats: 'all', readsChats: false }), 'all');
  assert.equal(await scopeOf({ savedChats: 'everything', readsChats: true }), 'none');
});

test('the command for the terminal is quoted for spaces and holds no token', () => {
  const parts = {
    program: '/Applications/My App/bin/Logseq Helper',
    script: '/Users/me/logseq $AI/bin/logseq-ai-orchestrator.ts',
    environment: { ELECTRON_RUN_AS_NODE: '1' },
  };
  assert.equal(
    connectCommand('claude-code', uuid(GARDEN), { ...parts, platform: 'darwin' }),
    'claude mcp add logseq-ai --scope local -e ELECTRON_RUN_AS_NODE=1 -- "/Applications/My App/bin/Logseq Helper" ' +
      `"/Users/me/logseq \\$AI/bin/logseq-ai-orchestrator.ts" mcp claude-code --project ${uuid(GARDEN)}`,
  );
  assert.match(
    connectCommand('claude-code', uuid(GARDEN), {
      ...parts,
      script: 'C:\\My Apps\\orchestrator.ts',
      platform: 'win32',
    }),
    /"C:\\My Apps\\orchestrator.ts"/,
  );
  const codex = connectCommand('codex', uuid(GARDEN), { ...parts, codex: '/Apps/Chat GPT/codex', platform: 'darwin' });
  assert.ok(
    codex.startsWith(`"/Apps/Chat GPT/codex" mcp add logseq-ai-${uuid(GARDEN).slice(-8)} --env ELECTRON`),
    codex,
  );
  assert.ok(codex.endsWith(` mcp codex --project ${uuid(GARDEN)}`), codex);
  assert.match(connectCommand('codex', uuid(GARDEN), { ...parts, platform: 'darwin' }), /^codex mcp add/);
  assert.match(
    connectCommand('codex', uuid(GARDEN), { ...parts, codex: 'C:\\My Apps\\codex.exe', platform: 'win32' }),
    /^& "C:/,
  );
});

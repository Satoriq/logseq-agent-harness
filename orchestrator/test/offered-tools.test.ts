import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createRuntime } from '../src/application/orchestrator-runtime/index.ts';
import type { Runtime } from '../src/application/orchestrator-runtime/index.ts';
import {
  dataPaths,
  defaultConfig,
  ensureDataDirs,
  mergeConfig,
} from '../src/configuration/orchestrator-configuration/index.ts';
import { delegateTools, MCP_TOOL_PREFIX } from '../src/providers/claude-cli-provider/claude-arguments.ts';
import { loadOrCreateTokens } from '../src/security/token-authentication/index.ts';
import type { ToolDef } from '../src/tools/tool-contracts/index.ts';

type OfferedTool = Pick<ToolDef, 'name' | 'inputSchema'>;
type McpCaller = Parameters<Runtime['mcp']['handle']>[1];

/** Does nothing and starts nothing. These tests read the tool list and never call a tool. */
const NO_PROGRAM = '/usr/bin/false';
const CONNECTED_APP: McpCaller = { client: 'claude-desktop', locality: 'cloud' };
let folder: string;
let rt: Runtime;

before(async () => {
  folder = await mkdtemp(join(tmpdir(), 'lsai-offered-'));
  const paths = dataPaths(folder);
  await ensureDataDirs(paths);
  const config = mergeConfig(defaultConfig(), {
    graph: 'AI Sandbox',
    writeGraphs: ['AI Sandbox'],
    logseqBin: NO_PROGRAM,
    claudeBin: NO_PROGRAM,
  });
  rt = await createRuntime({ config, paths, tokens: await loadOrCreateTokens(paths.tokens) });
});

after(() => rm(folder, { recursive: true, force: true }));

async function offeredTo(caller: McpCaller): Promise<OfferedTool[]> {
  const { body } = await rt.mcp.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, caller);
  return (body as { result: { tools: OfferedTool[] } }).result.tools;
}

/** The real tools that a model of the panel can choose from, on a graph it may change. */
async function offeredInPanel(locality: 'cloud' | 'local'): Promise<OfferedTool[]> {
  const session = rt.mcp.sessions.create({ chatId: 'chat', turnId: 'turn', locality });
  try {
    return await offeredTo(session);
  } finally {
    rt.mcp.sessions.revoke(session);
  }
}

test('every parameter of every tool says what it is for, in the panel and in apps', async () => {
  const lists = [await offeredInPanel('cloud'), await offeredInPanel('local'), await offeredTo(CONNECTED_APP)];
  const unexplained = lists.flat().flatMap(({ name, inputSchema }) =>
    Object.entries((inputSchema.properties ?? {}) as Record<string, { description?: string }>)
      .filter(([, { description }]) => !description)
      .map(([parameter]) => `${name}.${parameter}`),
  );
  for (const tools of lists)
    assert.ok(
      tools.some(({ name }) => name === 'insert_blocks'),
      'the real tools are listed',
    );
  assert.deepEqual(unexplained, []);
});

test('a Claude subagent works on notes and plans, and leaves the window, attachments and memory alone', async () => {
  const offered = (await offeredInPanel('cloud')).map(({ name }) => `${MCP_TOOL_PREFIX}${name}`);
  const delegated = delegateTools(new Set(['Agent', ...offered]));
  const kept = offered.filter((name) => !delegated.includes(name)).map((name) => name.slice(MCP_TOOL_PREFIX.length));
  assert.deepEqual(kept.sort(), [
    'forget',
    'import_to_project',
    'open_block',
    'open_page',
    'read_memory',
    'remember',
    'save_image',
  ]);
  assert.deepEqual(delegateTools(new Set(offered)), [], 'nothing without the Agent tool');
});

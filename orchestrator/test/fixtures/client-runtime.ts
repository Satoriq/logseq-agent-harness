import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRuntime } from '../../src/application/orchestrator-runtime/index.ts';
import type { Graph, Runtime } from '../../src/application/orchestrator-runtime/index.ts';
import { loadOrCreateTokens } from '../../src/security/token-authentication/index.ts';
import type { Tokens } from '../../src/security/token-authentication/index.ts';
import {
  dataPaths,
  defaultConfig,
  ensureDataDirs,
  mergeConfig,
} from '../../src/configuration/orchestrator-configuration/index.ts';
import type { ConnectedApps } from '../../src/mcp/connected-apps/index.ts';
import type { DataPaths } from '../../src/configuration/orchestrator-configuration/index.ts';
import { GraphReader } from '../../src/graph/graph-reader/index.ts';
import { connectClient, readConnections } from '../../src/mcp/client-connections/index.ts';
import { Policy } from '../../src/policy/privacy-policy/index.ts';
import { LogseqCli } from '../../src/tools/logseq-cli/index.ts';
import { GraphGuard, readTools } from '../../src/tools/graph-read-tools.ts';
import { Settings } from '../../src/configuration/orchestrator-settings/index.ts';
import { TERMS_VERSION } from '../../../core/src/contracts/terms.ts';
import type { ToolDef } from '../../src/tools/tool-contracts/index.ts';
import { FakeLogseq } from './fake-graph.ts';

/** Stands in for a write tool: shows a card, then reports the answer the way the real ones do. */
export const cardTool: ToolDef = {
  name: 'insert_blocks',
  description: 'write',
  inputSchema: { type: 'object' },
  kind: 'write',
  label: () => 'write',
  run: async (_args, ctx) => {
    if (!ctx.approve) throw new Error('no approve in the tool context');
    const { view, decision } = await ctx.approve({
      tool: 'insert_blocks',
      title: 'Add a block',
      target: 'page "AI Test"',
      body: { kind: 'text', text: 'x' },
      warnings: [],
    });
    const outcome = decision.decision === 'apply' ? 'applied' : 'rejected';
    ctx.resolved?.(view, outcome, decision.reason ?? '');
    return {
      text: outcome === 'applied' ? 'Applied: added a block' : `Not applied: ${decision.reason ?? ''}`,
      sentUuids: [],
      hiddenCount: 0,
    };
  },
};

/** The graph of that Orchestrator, and the connection that Claude Desktop has to it. */
export const TEST_GRAPH = { graph: 'AI Sandbox', root: null };
export const TEST_CONNECTION = { server: 'logseq-AI-Sandbox', place: TEST_GRAPH };

/** The token of an app's connection to one graph. */
export async function tokenOf(file: string, client: string, graph = TEST_GRAPH.graph): Promise<string | undefined> {
  const connections = await readConnections(file);
  return connections.find((one) => one.client === client && one.place?.graph === graph)?.token;
}

/** The settings file of that Orchestrator, as the panel's requests change it. */
export function settingsAt(paths: DataPaths): Settings {
  const fallback = () => ({ writes: false, edits: false, deletes: false });
  return new Settings({ file: paths.settings, graph: 'AI Sandbox', fallback });
}

/** An orchestrator on the fake graph with Claude Desktop connected. Nothing listens until you call rt.listen. */
export async function clientRuntime(connectedApps?: (paths: DataPaths, home: string) => ConnectedApps): Promise<{
  rt: Runtime;
  paths: DataPaths;
  home: string;
  token: string;
  tokens: Tokens;
}> {
  const paths = dataPaths(await mkdtemp(join(tmpdir(), 'lsai-clients-')));
  const home = await mkdtemp(join(tmpdir(), 'lsai-home-'));
  await ensureDataDirs(paths);
  const tokens = await loadOrCreateTokens(paths.tokens);
  const config = mergeConfig(defaultConfig(), { graph: 'AI Sandbox' });
  const fake = new FakeLogseq();
  const reader = new GraphReader({ run: fake.run, graph: 'AI Sandbox' });
  const policy = new Policy({ deny: [], allow: [] });
  const guard = new GraphGuard({ graph: 'AI Sandbox', serverList: fake.serverList });
  // Write tools next to the reads, as in a real graph. No connected app may save a memory.
  const remember: ToolDef = {
    name: 'remember',
    description: 'memory',
    inputSchema: { type: 'object' },
    kind: 'write',
    label: () => 'memory',
    run: async () => {
      throw new Error('a connected app reached the memory tools');
    },
  };
  const readMemory: ToolDef = { ...remember, name: 'read_memory', kind: 'read' };
  const readPastChats: ToolDef = { ...readMemory, name: 'read_past_chats', chatOnly: true, apps: true };
  const graph: Graph = {
    cli: new LogseqCli({ bin: '/bin/false', writeGraphs: [], timeoutMs: 1000, concurrency: 1 }),
    reader,
    policy,
    guard,
    tools: [
      ...readTools({ reader, policy, ensureGraph: () => guard.ensureGraphOpen() }),
      cardTool,
      remember,
      readMemory,
      readPastChats,
    ],
  };
  const rt = await createRuntime({
    ...{ config, paths, tokens, graph },
    ...(connectedApps ? { connectedApps: connectedApps(paths, home) } : {}),
  });
  await settingsAt(paths).terms.accept(TERMS_VERSION);
  await connectClient('claude-desktop', {
    tokensFile: paths.mcpClients,
    graph: TEST_GRAPH,
    home,
    node: '/opt/node',
    script: '/opt/orchestrator.ts',
  });
  return { rt, paths, home, tokens, token: (await tokenOf(paths.mcpClients, 'claude-desktop')) as string };
}

import { isProjectApp } from '../../../core/src/contracts/project-access.ts';
import { homedir } from 'node:os';
import { buildGraph } from '../application/orchestrator-runtime/index.ts';
import { runAgentCommandFor } from '../automation/agent-control.ts';
import { startSession } from '../automation/session.ts';
import { ORCHESTRATOR_SCRIPT } from '../automation/orchestrator-process.ts';
import type { DataPaths } from '../configuration/orchestrator-configuration/index.ts';
import { ConnectedWindow } from '../configuration/connected-window/index.ts';
import { runDoctor } from '../diagnostics/orchestrator-doctor/index.ts';
import { checkClaude } from '../diagnostics/verify-claude.ts';
import { checkCodex } from '../diagnostics/verify-codex.ts';
import {
  CHATGPT_CLIENT,
  CLAUDE_CODE_CLIENT,
  connectClient,
  disconnectClient,
  isMcpClient,
  MCP_CLIENTS,
  readConnections,
  SERVER_FLAG,
  OLD_SERVER_NAME,
} from '../mcp/client-connections/index.ts';
import { runStdio } from '../mcp/stdio-adapter/index.ts';
import { ProjectConnections } from '../projects/project-connections.ts';
import { API_PRESETS } from '../providers/api-provider/index.ts';
import { CLAUDE_MODELS } from '../providers/claude-cli-provider/index.ts';
import { isEffort } from '../providers/provider-utils.ts';
import { runtimeEnvironment, runtimeProgram } from '../runtime/logseq-runtime.ts';
import { addKeyCommand, keychain } from '../security/keychain-secrets/index.ts';
import { loadOrCreateTokens, rotateTokens } from '../security/token-authentication/index.ts';
import type { GraphPlace } from '../tools/graph-read-tools.ts';
import { print, readFlagValue, setExitCode } from './command-arguments.ts';
import type { Command, CommandContext } from './command-arguments.ts';
import { runHelperCommand } from './helper-command.ts';
import { runStartCommand } from './start-command.ts';
import { runToolCommand } from './tool-command.ts';

const DEFAULT_CHECK_PAGE = 'AI Test';
const CHATGPT_FROM_SETTINGS =
  "connect chatgpt: use the plugin's settings, under Connected apps. ChatGPT also needs a tunnel, which the Orchestrator runs.";
type McpClientName = (typeof MCP_CLIENTS)[number];

async function printToken(paths: DataPaths): Promise<void> {
  print((await loadOrCreateTokens(paths.tokens)).plugin);
}

async function printKeys(): Promise<void> {
  for (const preset of API_PRESETS) {
    const isSet = await keychain.has(preset.key);
    print(`${isSet ? 'set    ' : 'not set'}  ${preset.label}`);
    if (isSet) continue;

    print(`         get a key: ${preset.keysPage}`);
    print(`         then run:  ${addKeyCommand(preset.key)}`);
  }

  print(
    '\nThe key is asked for at a hidden prompt. The panel offers a provider within 30 seconds of its key being added.',
  );
}

async function replaceTokens(paths: DataPaths): Promise<void> {
  await rotateTokens(paths.tokens);
  print('New tokens written. Restart the orchestrator and paste the new plugin token into the plugin settings.');
}

async function runDoctorCommand({ args, config, paths }: CommandContext): Promise<void> {
  const samplePage = readFlagValue(args, '--sample-page');
  const sampleSearch = readFlagValue(args, '--sample-search');
  setExitCode(
    await runDoctor({
      config,
      paths,
      ...(samplePage !== undefined ? { samplePage } : {}),
      ...(sampleSearch !== undefined ? { sampleSearch } : {}),
    }),
  );
}

async function runCheckClaudeCommand({ args, config, paths }: CommandContext): Promise<void> {
  const model = readFlagValue(args, '--model') ?? 'sonnet';
  const modelIds = CLAUDE_MODELS.map(({ id }) => id);
  if (!modelIds.includes(model)) throw new Error(`--model must be one of ${modelIds.join(', ')}`);

  const effort = readFlagValue(args, '--effort') ?? 'low';

  if (!isEffort(effort) || effort === 'off') {
    throw new Error('--effort must be auto, low, medium, high, xhigh, max or ultracode');
  }

  const page = readFlagValue(args, '--page') ?? DEFAULT_CHECK_PAGE;
  setExitCode(await checkClaude({ config, paths, page, model, effort, web: args.includes('--web') }));
}

async function runCheckCodexCommand({ args, config, paths }: CommandContext): Promise<void> {
  const page = readFlagValue(args, '--page') ?? DEFAULT_CHECK_PAGE;
  setExitCode(await checkCodex({ config, paths, page }));
}

async function runAgentCommand({ args, config, paths }: CommandContext): Promise<void> {
  setExitCode(await runAgentCommandFor(args[0] ?? '', { paths, port: config.port }));
}

function requireClient(command: string, name: string | undefined): McpClientName {
  if (!isMcpClient(name)) throw new Error(`${command}: name an app: ${MCP_CLIENTS.join(', ')}`);

  return name;
}

function backupNote(files: readonly string[]): string {
  return `(changed ${files.join(' and ')}; the old version is next to it, ending in .logseq-ai.bak).`;
}

/** The graph of the window that has the Orchestrator, else the configured one. */
async function graphToConnect({ config, paths }: Pick<CommandContext, 'config' | 'paths'>): Promise<GraphPlace> {
  const { place } = await ConnectedWindow.open(paths.connectedWindow);
  if (place) return place;

  if (config.graph === null) {
    throw new Error('connect: open your graph in Logseq and start the Orchestrator there first.');
  }

  return { graph: config.graph, root: null };
}

async function runConnectCommand({ args, config, paths }: CommandContext): Promise<void> {
  const client = requireClient('connect', args[0]);
  if (client === CHATGPT_CLIENT) throw new Error(CHATGPT_FROM_SETTINGS);

  const graph = await graphToConnect({ config, paths });
  const { files, server } = await connectClient(client, {
    graph,
    tokensFile: paths.mcpClients,
    home: homedir(),
    env: process.env,
    node: runtimeProgram(),
    script: ORCHESTRATOR_SCRIPT,
    runtimeEnvironment: runtimeEnvironment(),
  });
  print(`Connected ${client} to the graph "${graph.graph}" as "${server}" ${backupNote(files)}`);
  print('Quit and reopen the app. No orchestrator restart is needed.');
}

async function runDisconnectCommand({ args, paths }: CommandContext): Promise<void> {
  const client = requireClient('disconnect', args[0]);
  const place = { home: homedir(), env: process.env };
  const files = await disconnectClient(client, { ...place, tokensFile: paths.mcpClients });
  print(files.length > 0 ? `Disconnected ${client} ${backupNote(files)}` : `Disconnected ${client}.`);
  print('Its token stopped working right away.');
}

/** Read again for every message, so a new or removed connection counts at once. */
function clientToken({ args, paths }: CommandContext): () => Promise<string | undefined> {
  const [name] = args;
  const project = readFlagValue(args, '--project');

  if (project !== undefined && isProjectApp(name)) {
    const connections = new ProjectConnections(paths.projectConnections);
    return () => connections.token(project, name);
  }

  // Claude Code connects only to a project. Codex can also connect without one.
  if (name === CLAUDE_CODE_CLIENT) throw new Error(`mcp ${name}: copy the command from the project's menu`);

  const client = requireClient('mcp', name);
  const server = readFlagValue(args, SERVER_FLAG) ?? OLD_SERVER_NAME;

  return async () => {
    const connections = await readConnections(paths.mcpClients);
    return connections.find((connection) => connection.client === client && connection.server === server)?.token;
  };
}

/** Started by a connected app. stdout carries MCP messages only. */
async function runMcpCommand(context: CommandContext): Promise<void> {
  await runStdio({
    port: context.config.port,
    token: clientToken(context),
    input: process.stdin,
    output: process.stdout,
    keepsOrchestratorRunning: context.args[0] !== CHATGPT_CLIENT,
  });
}

function runToolsCommand({ config, paths }: CommandContext): Promise<void> {
  for (const tool of buildGraph(config, { paths }).tools) print(`${tool.name} (${tool.kind})\n  ${tool.description}`);
  return Promise.resolve();
}

/** Commands that must work even when `config.json` is broken. */
export const SETUP_COMMANDS: ReadonlyMap<string, (paths: DataPaths) => Promise<void>> = new Map([
  ['token', printToken],
  ['keys', printKeys],
  ['rotate-token', replaceTokens],
]);

export const COMMANDS: ReadonlyMap<string, Command> = new Map([
  ['doctor', runDoctorCommand],
  ['check-claude', runCheckClaudeCommand],
  ['check-codex', runCheckCodexCommand],
  ['agent', runAgentCommand],
  ['helper', runHelperCommand],
  ['connect', runConnectCommand],
  ['disconnect', runDisconnectCommand],
  ['mcp', runMcpCommand],
  ['tools', runToolsCommand],
  ['tool', runToolCommand],
  ['start', runStartCommand],
  ['session', ({ config, paths }) => startSession(paths.logs, config.port)],
]);

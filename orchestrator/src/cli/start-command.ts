import type { Server } from 'node:http';
import { createRuntime } from '../application/orchestrator-runtime/index.ts';
import type { Runtime } from '../application/orchestrator-runtime/index.ts';
import type { SystemControls } from '../application/orchestrator-runtime/types.ts';
import { agentControllerFor } from '../automation/agent-control.ts';
import { SessionLifetime, sessionController } from '../automation/session.ts';
import { isOrchestratorHealthy } from '../automation/orchestrator-process.ts';
import { createHelperApp, defaultHelperAppDeps, helperLauncher } from '../automation/helper-app/index.ts';
import { createHelperSupervisor } from '../automation/helper-app/helper-supervisor.ts';
import { createMicrophoneLauncher, defaultMicrophoneLauncherDeps } from '../automation/microphone-launcher/index.ts';
import {
  ORCHESTRATOR_NAME,
  ORCHESTRATOR_VERSION,
  MAX_PORT,
  MIN_PORT,
} from '../configuration/orchestrator-configuration/index.ts';
import { ConnectedWindow } from '../configuration/connected-window/index.ts';
import { createConnectedApps } from '../mcp/connected-apps/index.ts';
import { shutdown } from '../http/orchestrator-http-server/index.ts';
import { log, recordCrash, startErrorDocument } from '../observability/orchestrator-logger/index.ts';
import { createPanelPairing, PAIRING_REQUEST_FILE } from '../security/panel-pairing/index.ts';
import { loadOrCreateTokens } from '../security/token-authentication/index.ts';
import { readFlagValue } from './command-arguments.ts';
import type { CommandContext } from './command-arguments.ts';

const FORCED_EXIT_DELAY_MS = 3_000;
/** The Orchestrator that is being replaced needs a moment to stop; until then both would use the same data. */
const REPLACE_FLAG = '--replace';
const REPLACE_WAIT_MS = 15_000;
const REPLACE_POLL_MS = 250;

/** `start`: serves the panel and connected apps until it is told to stop. */
export async function runStartCommand(context: CommandContext): Promise<void> {
  const diagnostics = startErrorDocument(context.paths.logs);
  // Only watches: the process still ends as it would without this.
  process.on('uncaughtExceptionMonitor', (error) => recordCrash('Orchestrator stopped by an error', error));

  try {
    await startOrchestrator(context, () => diagnostics.flush());
  } catch (error) {
    recordCrash('Orchestrator could not start', error);
    throw error;
  }
}

async function startOrchestrator(context: CommandContext, flush: () => Promise<void>): Promise<void> {
  const { args, config, paths } = context;
  const port = requestedPort(args, config.port);
  if (args.includes(REPLACE_FLAG)) await waitForOldOrchestrator(port);

  const lifetime = args.includes('--session') ? new SessionLifetime() : undefined;
  const controls = systemControls(context, port);
  const agent = controls.agentControl;

  if (agent) {
    const controller = lifetime ? sessionController(agent, paths.logs) : agent;
    controls.agentControl = {
      ...controller,
      status: async () => ({
        ...(await controller.status()),
        session: Boolean(lifetime),
        managed: process.env.LOGSEQ_AI_AGENT === '1',
        busy: runtime.busy(),
      }),
    };
  }

  const { connectedWindow, graph, graphRoot } = await startingGraph(context, port);
  const runtime: Runtime = await createRuntime({
    config: { ...config, graph },
    graphRoot,
    paths,
    tokens: await loadOrCreateTokens(paths.tokens),
    ...controls,
    ...(connectedWindow ? { connectedWindow } : {}),
    ...(lifetime ? { beginRequest: () => lifetime.begin() } : {}),
  });
  const actualPort = await listenOrExit(runtime, port);
  log.info(`${ORCHESTRATOR_NAME} ${ORCHESTRATOR_VERSION} listening on http://127.0.0.1:${actualPort}`, {
    dataDir: paths.root,
    allowedOrigins: config.allowedOrigins,
    graph,
  });
  void controls.connectedApps?.start();
  stopOnSignals(runtime, { flush, stopApps: () => controls.connectedApps?.stop() });

  if (lifetime) {
    runtime.server.once(
      'close',
      lifetime.watch(runtime.busy, () => process.emit('SIGTERM', 'SIGTERM')),
    );
  }
}

/** The graph of the window that had the Orchestrator last, else the one in config.json. A one-off Orchestrator follows no window. */
async function startingGraph({ config, paths }: CommandContext, port: number) {
  if (port !== config.port) return { graph: config.graph, graphRoot: null };

  const connectedWindow = await ConnectedWindow.open(paths.connectedWindow);
  const { graph, root } = connectedWindow.place ?? { graph: config.graph, root: null };
  return { connectedWindow, graph, graphRoot: root };
}

async function waitForOldOrchestrator(port: number): Promise<void> {
  for (let waited = 0; waited < REPLACE_WAIT_MS && (await isOrchestratorHealthy(port)); waited += REPLACE_POLL_MS) {
    await new Promise((resolve) => setTimeout(resolve, REPLACE_POLL_MS));
  }

  if (await isOrchestratorHealthy(port)) throw new Error('The previous Orchestrator did not release its port.');
}

function requestedPort(args: readonly string[], configuredPort: number): number {
  const flag = readFlagValue(args, '--port');
  const port = flag !== undefined ? Number(flag) : configuredPort;
  if (!Number.isInteger(port) || port < MIN_PORT || port > MAX_PORT) throw new Error('--port must be 1024-65535');

  return port;
}

/**
 * A plugin may manage only the login agent that launched this exact configured orchestrator, and pair only with
 * it. A one-off `start --port` is deliberately given neither.
 */
function systemControls({ config, paths }: CommandContext, port: number): SystemControls {
  if (port !== config.port) return {};

  const microphoneLauncher = createMicrophoneLauncher(defaultMicrophoneLauncherDeps());
  const { helperApp, helperSupervisor } = helperControls(paths.root, port);
  return {
    agentControl: agentControllerFor({ paths, port }),
    connectedApps: createConnectedApps(paths),
    pairing: createPanelPairing({ file: PAIRING_REQUEST_FILE, userId: process.getuid?.() }),
    helperApp,
    helperSupervisor,
    ...(microphoneLauncher ? { microphoneLauncher } : {}),
  };
}

/**
 * The helper app and what keeps it running. A plugin update moves the helper's files, so an installed app is
 * pointed at them again, then started in the tray when its settings say so.
 */
function helperControls(dataRoot: string, port: number) {
  const helperApp = createHelperApp(defaultHelperAppDeps(dataRoot, `http://127.0.0.1:${port}`));
  const helperSupervisor = createHelperSupervisor({ helper: helperApp, launch: helperLauncher() });
  void helperApp
    .prepare()
    .then(() => helperSupervisor.start())
    .catch((error: unknown) => log.warn('helper app not started', { error: String(error) }));
  return { helperApp, helperSupervisor };
}

async function listenOrExit(runtime: Runtime, port: number): Promise<number> {
  try {
    return await runtime.listen(port);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error;

    recordCrash('Orchestrator port is already in use', error);
    process.stderr.write(`${ORCHESTRATOR_NAME}: port ${port} is already in use (another orchestrator running?).\n`);
    // Under the login agent, exit "successfully" so launchd or systemd doesn't retry every 10 s.
    process.exit(process.env.LOGSEQ_AI_AGENT === '1' ? 0 : 1);
  }
}

function stopOnSignals(
  { server, turns }: { server: Server; turns: Runtime['turns'] },
  { flush, stopApps }: { flush: () => Promise<void>; stopApps: () => void },
): void {
  const stop = (): void => {
    log.info('shutting down');
    turns.close();
    stopApps();
    void shutdown(server)
      .then(flush)
      .then(() => process.exit(0));
    setTimeout(() => process.exit(0), FORCED_EXIT_DELAY_MS).unref();
  };

  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

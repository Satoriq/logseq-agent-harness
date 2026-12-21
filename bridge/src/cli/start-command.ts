import type { Server } from 'node:http';
import { createRuntime } from '../application/bridge-runtime/index.ts';
import type { Runtime } from '../application/bridge-runtime/index.ts';
import { agentControllerFor } from '../automation/agent-control.ts';
import { SessionLifetime, sessionController } from '../automation/session.ts';
import { isBridgeHealthy } from '../automation/bridge-process.ts';
import { createHelperApp, defaultHelperAppDeps, helperLauncher } from '../automation/helper-app/index.ts';
import { createHelperSupervisor } from '../automation/helper-app/helper-supervisor.ts';
import { createMicrophoneLauncher, defaultMicrophoneLauncherDeps } from '../automation/microphone-launcher/index.ts';
import { BRIDGE_NAME, BRIDGE_VERSION, MAX_PORT, MIN_PORT } from '../configuration/bridge-configuration/index.ts';
import { shutdown } from '../http/bridge-http-server/index.ts';
import { log, startErrorDocument } from '../observability/bridge-logger/index.ts';
import { createPanelPairing, PAIRING_REQUEST_FILE } from '../security/panel-pairing/index.ts';
import { loadOrCreateTokens } from '../security/token-authentication/index.ts';
import { readFlagValue } from './command-arguments.ts';
import type { CommandContext } from './command-arguments.ts';

const FORCED_EXIT_DELAY_MS = 3_000;
/** The Bridge that is being replaced needs a moment to stop; until then both would use the same data. */
const REPLACE_FLAG = '--replace';
const REPLACE_WAIT_MS = 15_000;
const REPLACE_POLL_MS = 250;

/** `start`: serves the panel and connected apps until it is told to stop. */
export async function runStartCommand(context: CommandContext): Promise<void> {
  const { args, config, paths } = context;
  const port = requestedPort(args, config.port);
  if (args.includes(REPLACE_FLAG)) await waitForOldBridge(port);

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

  const diagnostics = startErrorDocument(paths.logs);
  const runtime: Runtime = await createRuntime({
    config,
    paths,
    tokens: await loadOrCreateTokens(paths.tokens),
    ...controls,
    ...(lifetime ? { beginRequest: () => lifetime.begin() } : {}),
  });
  const actualPort = await listenOrExit(runtime, port);
  log.info(`${BRIDGE_NAME} ${BRIDGE_VERSION} listening on http://127.0.0.1:${actualPort}`, {
    dataDir: paths.root,
    allowedOrigins: config.allowedOrigins,
    graph: config.graph,
  });
  stopOnSignals(runtime, () => diagnostics.flush());

  if (lifetime) {
    runtime.server.once(
      'close',
      lifetime.watch(runtime.busy, () => process.emit('SIGTERM', 'SIGTERM')),
    );
  }
}

async function waitForOldBridge(port: number): Promise<void> {
  for (let waited = 0; waited < REPLACE_WAIT_MS && (await isBridgeHealthy(port)); waited += REPLACE_POLL_MS) {
    await new Promise((resolve) => setTimeout(resolve, REPLACE_POLL_MS));
  }

  if (await isBridgeHealthy(port)) throw new Error('The previous Bridge did not release its port.');
}

function requestedPort(args: readonly string[], configuredPort: number): number {
  const flag = readFlagValue(args, '--port');
  const port = flag !== undefined ? Number(flag) : configuredPort;
  if (!Number.isInteger(port) || port < MIN_PORT || port > MAX_PORT) throw new Error('--port must be 1024-65535');

  return port;
}

/**
 * A plugin may manage only the login agent that launched this exact configured bridge, and pair only with
 * it. A one-off `start --port` is deliberately given neither.
 */
function systemControls(
  { config, paths }: CommandContext,
  port: number,
): Pick<
  Parameters<typeof createRuntime>[0],
  'agentControl' | 'microphoneLauncher' | 'helperApp' | 'helperSupervisor' | 'pairing'
> {
  if (port !== config.port) return {};

  const microphoneLauncher = createMicrophoneLauncher(defaultMicrophoneLauncherDeps());
  const { helperApp, helperSupervisor } = helperControls(paths.root, port);
  return {
    agentControl: agentControllerFor({ paths, port }),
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

    process.stderr.write(`${BRIDGE_NAME}: port ${port} is already in use (another bridge running?).\n`);
    // Under the login agent, exit "successfully" so launchd or systemd doesn't retry every 10 s.
    process.exit(process.env.LOGSEQ_AI_AGENT === '1' ? 0 : 1);
  }
}

function stopOnSignals(
  { server, turns }: { server: Server; turns: Runtime['turns'] },
  flush: () => Promise<void>,
): void {
  const stop = (): void => {
    log.info('shutting down');
    turns.cancelAll();
    void shutdown(server)
      .then(flush)
      .then(() => process.exit(0));
    setTimeout(() => process.exit(0), FORCED_EXIT_DELAY_MS).unref();
  };

  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

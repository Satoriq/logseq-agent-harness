import { homedir } from 'node:os';
import { CHATGPT_APP, CONNECTED_APPS } from '../../../../core/src/contracts/connected-apps.ts';
import type {
  AppConnection,
  ConnectedAppId,
  ConnectedAppsReply,
  ConnectedAppStatus,
  Refusal,
} from '../../../../core/src/contracts/connected-apps.ts';
import { ORCHESTRATOR_SCRIPT } from '../../automation/orchestrator-process.ts';
import type { DataPaths } from '../../configuration/orchestrator-configuration/index.ts';
import { log } from '../../observability/orchestrator-logger/index.ts';
import { runtimeEnvironment, runtimeProgram } from '../../runtime/logseq-runtime.ts';
import { keychain } from '../../security/keychain-secrets/index.ts';
import { TunnelProcess } from '../chatgpt-tunnel/tunnel-process.ts';
import { createTunnelProgram } from '../chatgpt-tunnel/tunnel-program.ts';
import type { GraphPlace } from '../../tools/graph-read-tools.ts';
import {
  adapterArguments,
  connectClient,
  connectionsOf,
  disconnectClient,
  readConnections,
  repairClient,
} from '../client-connections/index.ts';
import type { ClientConnection } from '../client-connections/index.ts';
import { isEntryWorking, isInstalled } from '../client-connections/client-setup.ts';
import { ConnectedAppError } from '../client-connections/connected-app-error.ts';
import { isSameGraph } from '../client-connections/connection-store.ts';
import type { ClientPlace } from '../client-connections/client-config-files.ts';
import type { AdapterProgram } from '../client-connections/types.ts';
import { AppActivity } from './app-activity.ts';
import type { ConnectionId } from './app-activity.ts';
import { ChatgptConnection } from './chatgpt-connection.ts';
import type { TunnelInput } from './chatgpt-connection.ts';
import { CONNECTED_APP_ERROR } from './connected-apps-constants.ts';

export { ConnectedAppError } from '../client-connections/connected-app-error.ts';

export type ConnectedAppsOptions = {
  place: ClientPlace;
  tokensFile: string;
  program: AdapterProgram;
  chatgpt: ChatgptConnection;
  now?: () => number;
};

/** What a click on Connect names. */
export type ConnectRequest = TunnelInput & {
  /** The graph that the Orchestrator works with now. */
  place: GraphPlace | null;
  /** The graph that the button named. */
  graph?: string | undefined;
};

/** The apps on the settings page: connects a graph to them, disconnects it and says how each connection is. */
export class ConnectedApps {
  readonly #options: ConnectedAppsOptions;
  readonly #activity: AppActivity;
  /** Each change reads and rewrites the same files, so they run one after another. */
  #changes: Promise<unknown> = Promise.resolve();

  constructor(options: ConnectedAppsOptions) {
    this.#options = options;
    this.#activity = new AppActivity(options.now ?? Date.now);
  }

  /** `place` is the graph that the Orchestrator works with now. */
  async list(place: GraphPlace | null): Promise<ConnectedAppsReply> {
    const connections = await readConnections(this.#options.tokensFile);
    const hasChatgpt = connectionsOf(CHATGPT_APP, connections).length > 0;
    return {
      graph: place?.graph ?? null,
      apps: await Promise.all(CONNECTED_APPS.map((app) => this.#statusOf(app, connections, place))),
      tunnel: await this.#options.chatgpt.status(hasChatgpt),
    };
  }

  connect(app: ConnectedAppId, { place: graph, graph: named, ...tunnel }: ConnectRequest): Promise<void> {
    return this.#enqueue(async () => {
      if (!graph) throw new ConnectedAppError(CONNECTED_APP_ERROR.noGraph);
      if (named !== undefined && named !== graph.graph) throw new ConnectedAppError(CONNECTED_APP_ERROR.otherGraph);

      const { place, tokensFile, program, chatgpt } = this.#options;

      if (app === CHATGPT_APP) {
        await chatgpt.save(tunnel);
        await chatgpt.prepare();
      }

      const { server } = await connectClient(app, { ...place, ...program, tokensFile, graph });
      // After the token: the tunnel program tries the connection as soon as it runs.
      if (app === CHATGPT_APP) await this.#startTunnel(server);
    });
  }

  repair(app: ConnectedAppId): Promise<void> {
    const { place, program, tokensFile } = this.#options;
    return this.#enqueue(() => repairClient(app, { ...place, ...program, tokensFile }));
  }

  /** The token goes first, so the app is cut off whatever happens next. Without `server`, all of its graphs go. */
  disconnect(app: ConnectedAppId, server?: string): Promise<void> {
    return this.#enqueue(async () => {
      const { place, tokensFile, chatgpt } = this.#options;
      const ended = connectionsOf(app, await readConnections(tokensFile)).filter(
        (connection) => (server ?? connection.server) === connection.server,
      );
      if (app === CHATGPT_APP && ended.length > 0) chatgpt.stop();

      await disconnectClient(app, { ...place, tokensFile, server });
      for (const connection of ended) this.#activity.forget(connection);
    });
  }

  async forgetTunnelKey(): Promise<void> {
    await this.disconnect(CHATGPT_APP);
    await this.#options.chatgpt.forgetKey();
  }

  /** Called for every request of a connected app. Keeps the time, never the message. */
  recordRequest(connection: ConnectionId, message: unknown): void {
    this.#activity.record(connection, message);
  }

  recordRefusal(connection: ConnectionId, refusal: Refusal): void {
    this.#activity.recordRefusal(connection, refusal);
  }

  /** The tunnel comes back with the Orchestrator while ChatGPT is connected. */
  async start(): Promise<void> {
    const [connection] = connectionsOf(CHATGPT_APP, await readConnections(this.#options.tokensFile));
    if (!connection) return;

    await this.#options.chatgpt.start(this.#adapterFor(connection.server)).catch((error: unknown) => {
      log.warn('the ChatGPT tunnel was not started', { error: String(error) });
    });
  }

  stop(): void {
    this.#options.chatgpt.stop();
  }

  /** Without a running tunnel, ChatGPT is not connected: a click that failed leaves no token behind. */
  async #startTunnel(server: string): Promise<void> {
    try {
      await this.#options.chatgpt.start(this.#adapterFor(server));
    } catch (error) {
      await disconnectClient(CHATGPT_APP, { ...this.#options.place, tokensFile: this.#options.tokensFile });
      throw error;
    }
  }

  #adapterFor(server: string): string[] {
    const { node, script } = this.#options.program;
    return [node, ...adapterArguments(script, CHATGPT_APP, server)];
  }

  async #statusOf(
    app: ConnectedAppId,
    connections: readonly ClientConnection[],
    place: GraphPlace | null,
  ): Promise<ConnectedAppStatus> {
    return {
      id: app,
      isInstalled: app === CHATGPT_APP || (await isInstalled(app, this.#options.place)),
      connections: await Promise.all(connectionsOf(app, connections).map((one) => this.#describe(one, place))),
    };
  }

  async #describe(connection: ClientConnection, openGraph: GraphPlace | null): Promise<AppConnection> {
    const { client, server, place } = connection;
    // A connection without a graph is replaced, not repaired.
    const hasEntry = client !== CHATGPT_APP && place !== null;
    return {
      server,
      graph: place?.graph ?? null,
      isOpenGraph: isSameGraph(place, openGraph),
      needsRepair: hasEntry && !(await isEntryWorking({ client, server }, this.#options.place)),
      ...this.#activity.of(connection),
    };
  }

  #enqueue(change: () => Promise<void>): Promise<void> {
    const result = this.#changes.then(change);
    this.#changes = result.catch(() => undefined);
    return result;
  }
}

/** For the normal Orchestrator only: it changes the config files of the user's own apps. */
export function createConnectedApps(paths: DataPaths): ConnectedApps {
  const program = { node: runtimeProgram(), script: ORCHESTRATOR_SCRIPT, runtimeEnvironment: runtimeEnvironment() };
  const chatgpt = new ChatgptConnection({
    file: paths.chatgptTunnel,
    secrets: keychain,
    tunnel: new TunnelProcess(paths.run),
    program: createTunnelProgram(paths.tunnelProgram),
    runtimeEnvironment: program.runtimeEnvironment,
  });
  return new ConnectedApps({
    place: { home: homedir(), env: process.env },
    tokensFile: paths.mcpClients,
    program,
    chatgpt,
  });
}

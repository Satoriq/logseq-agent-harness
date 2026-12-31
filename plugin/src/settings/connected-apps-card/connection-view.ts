import type {
  AppConnection,
  ConnectedAppId,
  ConnectedAppsReply,
  ConnectedAppStatus,
  TunnelStatus,
} from '../../../../core/src/contracts/connected-apps.ts';
import { CHATGPT_APP } from '../../../../core/src/contracts/connected-apps.ts';
import {
  APP_TEXT,
  BUSY_POLL_MS,
  CONNECTED_APPS_TEXT as TEXT,
  IDLE_POLL_MS,
  OUTDATED_ORCHESTRATOR_ERROR,
  REFUSAL_TEXT,
  TUNNEL_PROBLEM_TEXT,
  TUNNEL_TEXT,
} from './connected-apps-card-constants.ts';

/** The dot beside a graph: working, needs something, broken, or paused. */
export type ConnectionTone = 'online' | 'waiting' | 'offline' | 'off';
export type ConnectionView = { text: string; tone: ConnectionTone };

/** What an app's row shows apart from its graphs. An empty text hides that part. */
export type RowView = {
  text: string;
  connectLabel: string;
  canRepair: boolean;
  canForgetKey: boolean;
  canOpenPlugins: boolean;
  hasForm: boolean;
};

type OpenGraphAndTunnel = Pick<ConnectedAppsReply, 'graph' | 'tunnel'>;

function shownTime(at: number): string {
  return new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

/** A refused request is the last use too, so only the reason is shown then. */
function withLastUse(text: string, { lastUsedAt, lastRefusal }: AppConnection): string {
  if (lastRefusal) {
    const { at, reason, openGraph = '' } = lastRefusal;
    // A newer Orchestrator can have reasons that this panel does not know.
    const explain = Object.hasOwn(REFUSAL_TEXT, reason) ? REFUSAL_TEXT[reason] : REFUSAL_TEXT.failed;
    return `${text} ${TEXT.lastRefused(shownTime(at), explain(openGraph))}`;
  }

  return lastUsedAt === undefined ? text : `${text} ${TEXT.lastUsed(shownTime(lastUsedAt))}`;
}

/** What keeps the connection from working at all, whichever graph is open. */
function problemOf(id: ConnectedAppId, connection: AppConnection, tunnel: TunnelStatus): string | null {
  if (connection.graph === null) return TEXT.old;
  if (id === CHATGPT_APP) return tunnel.state === 'failed' ? TUNNEL_PROBLEM_TEXT[tunnel.problem ?? 'stopped'] : null;

  return connection.needsRepair ? TEXT.broken : null;
}

/** Once ChatGPT has used a tool, its side is set up. */
function connectedText({ server, lastUsedAt }: AppConnection, { tunnelId }: TunnelStatus): string {
  const { connected, lastStep } = TUNNEL_TEXT;
  return lastUsedAt === undefined ? `${connected} ${lastStep(server, tunnelId ?? '')}` : connected;
}

function workingView(id: ConnectedAppId, connection: AppConnection, tunnel: TunnelStatus): ConnectionView {
  if (id === CHATGPT_APP) {
    return tunnel.state === 'connected'
      ? { text: withLastUse(connectedText(connection, tunnel), connection), tone: 'online' }
      : { text: TUNNEL_TEXT.starting, tone: 'waiting' };
  }

  return connection.isRunning
    ? { text: withLastUse(TEXT.running, connection), tone: 'online' }
    : { text: withLastUse(APP_TEXT[id].waiting, connection), tone: 'waiting' };
}

/** What the line of one graph says. */
export function connectionView(
  id: ConnectedAppId,
  connection: AppConnection,
  { graph, tunnel }: OpenGraphAndTunnel,
): ConnectionView {
  const problem = problemOf(id, connection, tunnel);
  if (problem !== null) return { text: problem, tone: 'offline' };

  if (!connection.isOpenGraph) {
    return { text: withLastUse(TEXT.otherGraph(connection.graph ?? '', graph), connection), tone: 'off' };
  }

  return workingView(id, connection, tunnel);
}

/** The fields stay while the tunnel does not work, so a wrong id or key can be replaced. */
export function needsTunnelForm({ state }: TunnelStatus): boolean {
  return state === 'off' || state === 'failed';
}

function rowText({ connections, isInstalled }: ConnectedAppStatus, graph: string | null): string {
  if (graph === null) return TEXT.noGraph;
  if (connections.length > 0) return '';

  return isInstalled ? TEXT.off : TEXT.notInstalled;
}

export function rowView(app: ConnectedAppStatus, { graph, tunnel }: OpenGraphAndTunnel): RowView {
  const { connections } = app;
  const isTunnel = app.id === CHATGPT_APP;
  const isGraphConnected = connections.some(({ isOpenGraph }) => isOpenGraph);
  const hasForm = isTunnel && needsTunnelForm(tunnel);
  const canConnect = graph !== null && (hasForm || !isGraphConnected);
  // ChatGPT's one tunnel moves to this graph. The other apps keep their other graphs.
  const connectLabel = isTunnel && !hasForm ? TEXT.connectInstead : TEXT.connect;
  return {
    text: rowText(app, graph),
    connectLabel: canConnect ? connectLabel(graph) : '',
    canRepair: connections.some(({ needsRepair }) => needsRepair),
    canForgetKey: isTunnel && connections.length === 0 && tunnel.hasKey,
    canOpenPlugins: isTunnel && tunnel.state === 'connected',
    hasForm,
  };
}

/** How soon to ask again: soon while a click or an app that opens is about to change something. */
export function pollDelay(reply: ConnectedAppsReply): number {
  const isWaiting = reply.apps.some(({ id, connections }) =>
    connections.some((connection) => connectionView(id, connection, reply).tone === 'waiting'),
  );
  return isWaiting ? BUSY_POLL_MS : IDLE_POLL_MS;
}

/** Explains why the connections could not be read. */
export function connectionsFailure(error: unknown): string {
  const isOutdated = error instanceof Error && OUTDATED_ORCHESTRATOR_ERROR.test(error.message);
  return isOutdated ? TEXT.outdatedOrchestrator : TEXT.offlineOrchestrator;
}

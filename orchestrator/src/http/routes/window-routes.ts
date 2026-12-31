import type { IncomingMessage } from 'node:http';
import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import { otherWindowMessage, WINDOW_PARAMETER } from '../../../../core/src/contracts/orchestrator-window.ts';
import type { WindowReply } from '../../../../core/src/contracts/orchestrator-window.ts';
import { MAX_GRAPH_NAME_CHARS } from '../../../../core/src/shared/text-limits.ts';
import type { ConnectedWindow } from '../../configuration/connected-window/index.ts';
import { graphRootFrom } from '../../graph/graph-root.ts';
import type { GraphPlace } from '../../tools/graph-read-tools.ts';
import type { ServerDeps } from '../orchestrator-http-server/types.ts';
import { badRequest, HttpError, notFound } from '../http-error.ts';
import { isUuid, optionalString, readJsonBody } from '../request-body.ts';
import { recordSettingChange } from './route-context.ts';
import type { RouteContext, Routes } from './route-context.ts';

export const MAX_GRAPH_PATH_CHARS = 4_096;
const WINDOW_ROUTE = 'POST window';
const WINDOW_CLOSED = 'That Logseq window is closed. Choose another one';

export const WINDOW_ROUTES: Routes = { [WINDOW_ROUTE]: connectWindow };

/**
 * What any window may ask: to be connected, how the Orchestrator runs, and to restart it after an update. None of them
 * reads a note or a chat.
 */
const ROUTES_FOR_ANY_WINDOW: ReadonlySet<string> = new Set([WINDOW_ROUTE, 'GET agent', 'POST agent', 'POST error-log']);

/** The id of the Logseq window that sent a request. A plugin from before these ids sends none. */
export function windowIdOf(url: URL): string | undefined {
  const id = url.searchParams.get(WINDOW_PARAMETER);
  return id !== null && isUuid(id) ? id : undefined;
}

function requireAnswered(connectedWindow: ConnectedWindow, id: string | undefined): void {
  if (connectedWindow.answers(id)) return;

  throw new HttpError(HTTP_STATUS.locked, otherWindowMessage(connectedWindow.place?.graph));
}

/** Keeps every window but the connected one away from notes, chats and settings. */
export function requireConnectedWindow({ connectedWindow }: ServerDeps, url: URL, route: string): void {
  if (connectedWindow && !ROUTES_FOR_ANY_WINDOW.has(route)) requireAnswered(connectedWindow, windowIdOf(url));
}

/** The window went to another graph, so a restarted Orchestrator has to start there. */
export async function rememberWindowGraph({ connectedWindow }: ServerDeps, url: URL, place: GraphPlace): Promise<void> {
  const id = windowIdOf(url);
  if (!connectedWindow || !id) return;

  // The user can take the Orchestrator to another window while Logseq is still looking for this one's graph.
  requireAnswered(connectedWindow, id);
  await connectedWindow.connect(id, place);
}

/** The window's privacy lists are stored, so its graph may be read from now on. */
export async function rememberWindowLists({ connectedWindow }: ServerDeps, url: URL, graph: string): Promise<void> {
  await connectedWindow?.listsArrived(windowIdOf(url), graph);
}

type ParsedRequest = { place: GraphPlace | null; isTaking: boolean; moveTo: string | undefined };

/** What a window says about itself. Its graph is null while it shows none. */
async function readWindowRequest(request: IncomingMessage): Promise<ParsedRequest> {
  const body = await readJsonBody(request);
  const graph = optionalString(body, 'graph', MAX_GRAPH_NAME_CHARS);
  const folder = optionalString(body, 'path', MAX_GRAPH_PATH_CHARS);
  const root = folder ? await graphRootFrom(folder).catch(() => null) : null;
  const { moveTo } = body;
  if (moveTo !== undefined && (typeof moveTo !== 'string' || !isUuid(moveTo))) throw badRequest('invalid "moveTo"');

  return { place: graph ? { graph, root } : null, isTaking: body.take === true, moveTo };
}

function windowReply(connectedWindow: ConnectedWindow, id: string, place: GraphPlace | null): WindowReply {
  const isConnected = connectedWindow.answers(id);
  return {
    isConnected,
    graph: connectedWindow.place?.graph ?? null,
    ...(isConnected && connectedWindow.needsLists(place) ? { needsLists: true } : {}),
    windows: connectedWindow.windows(),
  };
}

/**
 * Connects the window that asks, when it may have the Orchestrator. The graph itself moves with the window's next
 * `active-graph`, and no note is read until the window has sent its privacy lists after that.
 */
async function connectWindow({ request, url, dependencies, reply }: RouteContext): Promise<void> {
  const { connectedWindow } = dependencies;
  if (!connectedWindow) throw notFound();

  const id = windowIdOf(url);
  if (!id) throw badRequest(`"${WINDOW_PARAMETER}" must be the id of a window`);

  const { place, isTaking, moveTo } = await readWindowRequest(request);
  if (isTaking && !place) throw badRequest('Open a graph in this window first.');

  connectedWindow.report(id, place);

  if (moveTo !== undefined) {
    if (!(await connectedWindow.moveTo(moveTo))) throw new HttpError(HTTP_STATUS.conflict, WINDOW_CLOSED);

    recordSettingChange(dependencies, 'window', 'moved');
  } else if (place && (await connectedWindow.offer(id, place, isTaking))) {
    recordSettingChange(dependencies, 'window', isTaking ? 'taken' : 'connected');
  }

  reply(windowReply(connectedWindow, id, place));
}

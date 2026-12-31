import type { IncomingMessage, ServerResponse } from 'node:http';
import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import { ORCHESTRATOR_NAME, ORCHESTRATOR_VERSION } from '../../configuration/orchestrator-configuration/index.ts';
import type { ClientScope } from '../../security/token-authentication/index.ts';
import type { ServerDeps } from '../orchestrator-http-server/types.ts';
import { HttpError, notFound } from '../http-error.ts';
import { sendJson } from '../http-response-utils.ts';
import { ANSWER_ROUTES } from './answer-routes.ts';
import { ORCHESTRATOR_ROUTES } from './orchestrator-routes.ts';
import { CHAT_ROUTES } from './chat-routes.ts';
import { CONNECTED_APP_ROUTES } from './connected-app-routes.ts';
import { ERROR_LOG_ROUTES } from './error-log-routes.ts';
import { FORGET_ROUTES } from './forget-routes.ts';
import { IMPORT_ROUTES } from './import-routes.ts';
import { INVESTIGATION_ROUTES } from './investigation-routes.ts';
import { JOURNAL_SUMMARY_ROUTES } from './journal-summary-routes.ts';
import { PINNED_ROUTES } from './pinned-routes.ts';
import { GRAPH_ROUTES } from './graph-routes.ts';
import { MCP_SERVER_ROUTES } from './mcp-server-routes.ts';
import { JOB_ROUTES } from './job-routes.ts';
import { PANEL_STATE_ROUTES } from './panel-state-routes.ts';
import { PROJECT_ROUTES } from './project-routes.ts';
import type { RouteHandler } from './route-context.ts';
import { SETTINGS_ROUTES } from './settings-routes.ts';
import { TASK_JOB_ROUTES } from './task-job-routes.ts';
import { requireConnectedWindow, WINDOW_ROUTES, windowIdOf } from './window-routes.ts';

const HEALTH_ROUTE = 'GET health';

/** Every route the panel's token reaches. A Map, so a path like "constructor" never finds a handler. */
const PANEL_ROUTES: ReadonlyMap<string, RouteHandler> = new Map(
  [
    ORCHESTRATOR_ROUTES,
    SETTINGS_ROUTES,
    GRAPH_ROUTES,
    PROJECT_ROUTES,
    FORGET_ROUTES,
    IMPORT_ROUTES,
    INVESTIGATION_ROUTES,
    PINNED_ROUTES,
    JOURNAL_SUMMARY_ROUTES,
    ANSWER_ROUTES,
    CHAT_ROUTES,
    PANEL_STATE_ROUTES,
    MCP_SERVER_ROUTES,
    CONNECTED_APP_ROUTES,
    JOB_ROUTES,
    TASK_JOB_ROUTES,
    ERROR_LOG_ROUTES,
    WINDOW_ROUTES,
  ].flatMap((routes) => Object.entries(routes)),
);

/**
 * What the helper app's token reaches: its chats, their approval cards and what the chat view reads, plus its
 * own event stream and reports. Never API keys, MCP servers, connected apps, settings changes (privacy rules come from Logseq), the login
 * agent, launchers, installing the helper, graph events or the browser index's answers.
 */
const HELPER_SCOPE_ROUTES: ReadonlySet<string> = new Set([
  ...Object.keys(CHAT_ROUTES),
  // The shared tabs; its preferences part refuses the helper (see panel-state-routes.ts).
  ...Object.keys(PANEL_STATE_ROUTES),
  'POST approvals/:id',
  'POST approvals/:id/undo',
  // The app has no note index: the Orchestrator asks the plugin in Logseq for a message's close matches.
  'POST note-search',
  'GET page-context',
  // Names and descriptions for the app's own menus; the Orchestrator reads a picked skill or project itself.
  'GET skills',
  'GET projects',
  // The panel's Inbox: @ai requests from notes, decided by the user like approvals.
  'GET inbox',
  'POST inbox/:id',
  // A job may do no more than a message from this window, which carries its own permissions.
  ...Object.keys(JOB_ROUTES),
  ...Object.keys(TASK_JOB_ROUTES),
  // Answers from chats that this window shows anyway.
  ...Object.keys(PINNED_ROUTES),
  // Holds no chat or note text; the app reports its errors like the panel does.
  ...Object.keys(ERROR_LOG_ROUTES),
  'GET providers',
  'GET codex-status',
  'GET claude-status',
  'GET settings',
  'GET instructions',
  'GET memory-suggestions',
  'POST memory-suggestions/:id',
  'GET helper/:id',
  'POST helper/:id',
]);

function isAllowed(scope: ClientScope, route: string): boolean {
  return scope === 'plugin' || (scope === 'helper' && HELPER_SCOPE_ROUTES.has(route));
}

export type AuthenticatedRequest = {
  request: IncomingMessage;
  response: ServerResponse;
  url: URL;
  scope: ClientScope;
  corsHeaders: Record<string, string>;
};

/** Answers one /v1 request whose host, origin and token were already checked. */
export async function routeRequest(
  { request, response, url, scope, corsHeaders }: AuthenticatedRequest,
  dependencies: ServerDeps,
): Promise<void> {
  const reply = (body: unknown, status: number = HTTP_STATUS.ok): void => {
    sendJson(response, { status, body, headers: corsHeaders });
  };

  const { route, resourceId } = routeOf(request.method ?? 'GET', url);

  if (route === HEALTH_ROUTE) {
    reply({ ok: true, name: ORCHESTRATOR_NAME, version: ORCHESTRATOR_VERSION, epoch: dependencies.turns.epoch, scope });
    return;
  }

  const handler = PANEL_ROUTES.get(route);
  if (!handler) throw notFound();
  if (!isAllowed(scope, route)) throw new HttpError(HTTP_STATUS.forbidden, 'token scope does not allow this');

  // The Logseq AI app has no window of Logseq: it works with the graph of the connected one.
  if (scope === 'plugin') {
    requireConnectedWindow(dependencies, url, route);
    dependencies.connectedWindow?.track(windowIdOf(url), response);
  }

  await handler({ request, response, url, resourceId, corsHeaders, dependencies, scope, reply });
}

/** The pattern of the route a request asked for, without its ids. Undefined for a path that is no route. */
export function routeName({ method = 'GET', url = '/' }: IncomingMessage): string | undefined {
  const [path = ''] = url.split('?');
  const [, , resource = '', resourceId, ...actions] = path.split('/');
  const pattern = resourceId === undefined ? [resource] : [resource, ':id', ...actions];
  const route = `${method} ${pattern.join('/')}`;
  return PANEL_ROUTES.has(route) ? route : undefined;
}

/** "POST chats/:id/messages" for POST /v1/chats/<id>/messages, with the id apart. */
function routeOf(method: string, url: URL): { route: string; resourceId: string } {
  const [apiVersion, resource, resourceId, ...actions] = url.pathname.split('/').filter((segment) => segment !== '');
  if (apiVersion !== 'v1' || resource === undefined) throw notFound();

  const path = resourceId === undefined ? [resource] : [resource, ':id', ...actions];
  return { route: `${method} ${path.join('/')}`, resourceId: resourceId ?? '' };
}

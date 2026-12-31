import {
  CHATGPT_APP,
  MAX_SERVER_NAME_CHARS,
  MAX_TUNNEL_ID_CHARS,
  MAX_TUNNEL_KEY_CHARS,
} from '../../../../core/src/contracts/connected-apps.ts';
import type { ConnectedAppAction, ConnectedAppId } from '../../../../core/src/contracts/connected-apps.ts';
import { isMcpClient } from '../../mcp/client-connections/index.ts';
import { ConnectedAppError } from '../../mcp/connected-apps/index.ts';
import type { ConnectedApps } from '../../mcp/connected-apps/index.ts';
import { MAX_GRAPH_NAME_CHARS } from '../../../../core/src/shared/text-limits.ts';
import type { GraphPlace } from '../../tools/graph-read-tools.ts';
import type { ServerDeps } from '../orchestrator-http-server/types.ts';
import { badRequest, notFound } from '../http-error.ts';
import { optionalString, readJsonBody } from '../request-body.ts';
import { recordSettingChange } from './route-context.ts';
import type { RouteContext, Routes } from './route-context.ts';

const SETTING = 'connectedApps';
const NO_APP = 'No such app.';

type ChangeRequest = { app: ConnectedAppId; body: Record<string, unknown>; place: GraphPlace | null };
type Change = (apps: ConnectedApps, request: ChangeRequest) => Promise<void>;

/** The user's own clicks on the settings page. Only the panel's token gets here: no model and no connected app. */
const CHANGES: Readonly<Record<ConnectedAppAction, Change>> = {
  connect: (apps, { app, body, place }) =>
    apps.connect(app, {
      place,
      graph: optionalString(body, 'graph', MAX_GRAPH_NAME_CHARS),
      tunnelId: optionalString(body, 'tunnelId', MAX_TUNNEL_ID_CHARS),
      tunnelKey: optionalString(body, 'tunnelKey', MAX_TUNNEL_KEY_CHARS),
    }),
  repair: (apps, { app }) => apps.repair(app),
  disconnect: (apps, { app, body }) => apps.disconnect(app, optionalString(body, 'server', MAX_SERVER_NAME_CHARS)),
  'forget-key': async (apps, { app }) => {
    if (app !== CHATGPT_APP) throw badRequest('only ChatGPT has a key');

    await apps.forgetTunnelKey();
  },
};

/** Which apps use the notes through this Orchestrator. No answer holds a token or a key. */
export const CONNECTED_APP_ROUTES: Routes = {
  'GET connected-apps': async (context) =>
    context.reply(await requireApps(context).list(openGraphPlace(context.dependencies))),
  'POST connected-apps/:id': async (context) => {
    const apps = requireApps(context);
    const { resourceId } = context;
    if (!isMcpClient(resourceId)) throw notFound(NO_APP);

    const body = await readJsonBody(context.request);
    if (!isAction(body.action)) throw badRequest(`"action" must be one of: ${Object.keys(CHANGES).join(', ')}`);

    const { action } = body;
    const place = openGraphPlace(context.dependencies);
    await change(() => CHANGES[action](apps, { app: resourceId, body, place }));
    recordSettingChange(context.dependencies, SETTING, `${resourceId} ${action}`);
    context.reply(await apps.list(openGraphPlace(context.dependencies)));
  },
};

/** The graph of the connected window. An Orchestrator without a window has the one of its own configuration. */
function openGraphPlace({ connectedWindow, graphName, graphRoot }: ServerDeps): GraphPlace | null {
  if (connectedWindow?.place) return connectedWindow.place;

  const graph = graphName?.() ?? null;
  return graph === null ? null : { graph, root: graphRoot?.() ?? null };
}

function isAction(value: unknown): value is ConnectedAppAction {
  return typeof value === 'string' && Object.hasOwn(CHANGES, value);
}

function requireApps({ dependencies }: RouteContext): ConnectedApps {
  if (!dependencies.connectedApps) throw notFound();

  return dependencies.connectedApps;
}

async function change(run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (error) {
    throw error instanceof ConnectedAppError ? badRequest(error.message) : error;
  }
}

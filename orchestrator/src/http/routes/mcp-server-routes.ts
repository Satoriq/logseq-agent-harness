import {
  MAX_MCP_SERVER_NAME_CHARS,
  MAX_MCP_SERVER_URL_CHARS,
  MAX_MCP_TOKEN_CHARS,
} from '../../../../core/src/contracts/mcp-servers.ts';
import type { McpServerAction, McpSignIn, NewMcpServer } from '../../../../core/src/contracts/mcp-servers.ts';
import { omitUndefined } from '../../../../core/src/shared/objects.ts';
import { McpServerError } from '../../mcp/server-connections/index.ts';
import type { McpServers } from '../../mcp/server-connections/index.ts';
import { badRequest, notFound } from '../http-error.ts';
import { optionalString, readJsonBody } from '../request-body.ts';
import { recordSettingChange, requireUuid } from './route-context.ts';
import type { RouteContext, Routes } from './route-context.ts';

const SETTING = 'mcpServer';
const SIGN_IN_STARTED = 'sign-in opened';
const NOT_FOUND = 'That server is not connected any more.';
const NO_SIGN_IN = 'That sign-in is over. Start it again.';

/** What a change answers besides the list: a page where the user signs in first. */
type Change = (servers: McpServers) => Promise<McpSignIn | null | void>;

const ACTIONS: Readonly<Record<McpServerAction, (servers: McpServers, id: string) => ReturnType<Change>>> = {
  enable: (servers, id) => servers.setEnabled(id, true),
  disable: (servers, id) => servers.setEnabled(id, false),
  check: (servers, id) => servers.check(id),
  remove: (servers, id) => servers.remove(id),
  'sign-in': (servers, id) => servers.signIn(id),
};

/** The MCP servers whose tools chats can use. Only the panel's own token reaches these. */
export const MCP_SERVER_ROUTES: Routes = {
  'GET mcp-servers': async (context) => {
    context.reply({ servers: await requireServers(context).list() });
  },
  'POST mcp-servers': async (context) => {
    const server = readNewServer(await readJsonBody(context.request));
    await changeServers(context, 'add', (servers) => servers.add(server));
  },
  'POST mcp-servers/:id': async (context) => {
    const id = requireUuid(context, NOT_FOUND);
    const { action } = await readJsonBody(context.request);
    if (!isAction(action)) throw badRequest(`"action" must be one of: ${Object.keys(ACTIONS).join(', ')}`);

    await changeServers(context, action, (servers) => ACTIONS[action](servers, id));
  },
  'GET mcp-sign-ins/:id': async (context) => {
    const servers = requireServers(context);
    const progress = servers.signInProgress(requireUuid(context, NO_SIGN_IN));
    if (!progress) throw notFound(NO_SIGN_IN);

    context.reply({ ...progress, servers: await servers.list() });
  },
  'POST mcp-sign-ins/:id': (context) => {
    requireServers(context).cancelSignIn(requireUuid(context, NO_SIGN_IN));
    context.reply({ cancelled: true });
  },
};

function readNewServer(body: Record<string, unknown>): NewMcpServer {
  return {
    name: optionalString(body, 'name', MAX_MCP_SERVER_NAME_CHARS) ?? '',
    url: optionalString(body, 'url', MAX_MCP_SERVER_URL_CHARS) ?? '',
    ...omitUndefined({
      token: optionalString(body, 'token', MAX_MCP_TOKEN_CHARS),
      clientId: optionalString(body, 'clientId', MAX_MCP_TOKEN_CHARS),
      clientSecret: optionalString(body, 'clientSecret', MAX_MCP_TOKEN_CHARS),
    }),
  };
}

function isAction(value: unknown): value is McpServerAction {
  return typeof value === 'string' && Object.hasOwn(ACTIONS, value);
}

function requireServers({ dependencies }: RouteContext): McpServers {
  if (!dependencies.mcpServers) throw notFound();

  return dependencies.mcpServers;
}

async function changeServers(context: RouteContext, action: string, change: Change): Promise<void> {
  const servers = requireServers(context);

  try {
    const signIn = await change(servers);
    recordSettingChange(context.dependencies, SETTING, signIn ? SIGN_IN_STARTED : action);
    context.reply({ servers: await servers.list(), ...(signIn ? { signIn } : {}) });
  } catch (error) {
    throw error instanceof McpServerError ? badRequest(error.message) : error;
  }
}

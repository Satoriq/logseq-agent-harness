/** MCP servers the user connected, whose tools Orchestrator chats can use. Shared by the Orchestrator and the settings page. */

export const MCP_TOOL = { list: 'list_mcp_tools', call: 'call_mcp_tool' } as const;

export const MAX_MCP_SERVERS = 20;
export const MAX_MCP_SERVER_NAME_CHARS = 40;
export const MAX_MCP_SERVER_URL_CHARS = 2_000;
export const MAX_MCP_TOKEN_CHARS = 4_000;

/**
 * Where the browser returns to after a sign-in. Services without automatic registration ask for it when the
 * user registers an app there. The Orchestrator listens there only while it waits for one sign-in.
 */
export const MCP_SIGN_IN_PORT = 47616;
export const MCP_SIGN_IN_PATH = '/callback';
export const MCP_SIGN_IN_ADDRESS = `http://127.0.0.1:${MCP_SIGN_IN_PORT}${MCP_SIGN_IN_PATH}`;

/** One connected server as the panel shows it. The token never leaves the Orchestrator. */
export type McpServerStatus = {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  /** A pasted token, or the result of a sign-in, is in the password store. */
  hasToken: boolean;
  /** The user signed in, in the browser. */
  hasSignIn?: boolean;
  /** The sign-in is over, or the server wants more permissions. */
  needsSignIn?: boolean;
  /** The token is in a plain file, because the system's password store did not work. */
  unencrypted?: boolean;
  /** The names of its tools. Absent until the Orchestrator asked the server since it started. */
  tools?: string[];
};

/** `clientId` and `clientSecret` are of an app the user registered at the service, where it asks for that. */
export type NewMcpServer = { name: string; url: string; token?: string; clientId?: string; clientSecret?: string };

export type McpServerAction = 'enable' | 'disable' | 'check' | 'remove' | 'sign-in';

/** A sign-in that waits for the user. `url` is the service's page, to open in the browser. */
export type McpSignIn = { id: string; url: string };

/** With `signIn`, nothing is saved yet: the server is added when the user has signed in. */
export type McpServersReply = { servers: McpServerStatus[]; signIn?: McpSignIn };

export type McpSignInProgress = { state: 'waiting' | 'done' | 'failed'; error?: string; servers: McpServerStatus[] };

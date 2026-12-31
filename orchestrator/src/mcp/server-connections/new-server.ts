import {
  MAX_MCP_SERVER_NAME_CHARS,
  MAX_MCP_SERVERS,
  MAX_MCP_TOKEN_CHARS,
} from '../../../../core/src/contracts/mcp-servers.ts';
import type { NewMcpServer } from '../../../../core/src/contracts/mcp-servers.ts';
import { INVISIBLE_CHARACTERS } from '../../../../core/src/shared/inert-text.ts';
import { WHITESPACE_RUN } from '../../../../core/src/shared/text-patterns.ts';
import type { OwnClient } from '../server-sign-in/index.ts';
import { McpServerError } from './mcp-server-error.ts';
import { parseServerAddress } from './server-address.ts';
import { MCP_SERVER_ERROR } from './server-connections-constants.ts';
import type { McpServer } from './types.ts';

const VISIBLE_LINE = /^[\x21-\x7e]+$/;
const MIN_TOKEN_CHARS = 8;

export type CheckedServer = { name: string; url: string; token: string | null; ownClient: OwnClient | null };

function readName(raw: string): string {
  const name = raw.replace(INVISIBLE_CHARACTERS, '').replace(WHITESPACE_RUN, ' ').trim();
  if (name === '' || name.length > MAX_MCP_SERVER_NAME_CHARS) throw new McpServerError(MCP_SERVER_ERROR.name);

  return name;
}

/** One line to send in a header or a form. An empty field is null. */
function readLine(raw: string | undefined, minimumChars: number, problem: string): string | null {
  const line = raw?.trim() ?? '';
  if (line === '') return null;

  if (line.length < minimumChars || line.length > MAX_MCP_TOKEN_CHARS || !VISIBLE_LINE.test(line)) {
    throw new McpServerError(problem);
  }

  return line;
}

function readOwnClient({ clientId, clientSecret }: NewMcpServer): OwnClient | null {
  const id = readLine(clientId, 1, MCP_SERVER_ERROR.client);
  const secret = readLine(clientSecret, 1, MCP_SERVER_ERROR.client);
  if (id === null && secret !== null) throw new McpServerError(MCP_SERVER_ERROR.secretAlone);

  return id === null ? null : { id, secret, issuer: null };
}

/** What the user typed, or an error that says what to change. */
export function checkNewServer(server: NewMcpServer, orchestratorPort: number): CheckedServer {
  return {
    name: readName(server.name),
    url: parseServerAddress(server.url, orchestratorPort),
    token: readLine(server.token, MIN_TOKEN_CHARS, MCP_SERVER_ERROR.token),
    ownClient: readOwnClient(server),
  };
}

export function isSameServerName(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase();
}

export function requireRoomFor(name: string, servers: readonly McpServer[]): void {
  if (servers.length >= MAX_MCP_SERVERS) throw new McpServerError(MCP_SERVER_ERROR.tooMany);

  if (servers.some((server) => isSameServerName(server.name, name))) {
    throw new McpServerError(MCP_SERVER_ERROR.nameTaken);
  }
}

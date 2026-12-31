import { MAX_MCP_SERVER_URL_CHARS } from '../../../../core/src/contracts/mcp-servers.ts';
import { McpServerError } from './mcp-server-error.ts';
import { MCP_SERVER_ERROR } from './server-connections-constants.ts';

const LOOPBACK_HOST = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])$/u;
const PROTOCOL = { encrypted: 'https:', plain: 'http:' } as const;

export function isLoopback({ hostname }: URL): boolean {
  return LOOPBACK_HOST.test(hostname);
}

/** Encrypted, or on this computer. */
export function isEncryptedOrLocal(url: URL): boolean {
  return url.protocol === PROTOCOL.encrypted || (url.protocol === PROTOCOL.plain && isLoopback(url));
}

/**
 * The address to save, or an error the user can act on. Text from notes can go to a server, so it is always
 * encrypted on the way, except to a program on this computer.
 */
export function parseServerAddress(raw: string, orchestratorPort: number): string {
  const address = raw.trim();

  if (address.length > MAX_MCP_SERVER_URL_CHARS || !URL.canParse(address)) {
    throw new McpServerError(MCP_SERVER_ERROR.url);
  }

  const url = new URL(address);
  if (url.username !== '' || url.password !== '') throw new McpServerError(MCP_SERVER_ERROR.urlLogin);

  if (!isEncryptedOrLocal(url)) throw new McpServerError(MCP_SERVER_ERROR.insecure);

  if (isLoopback(url) && Number(url.port) === orchestratorPort) {
    throw new McpServerError(MCP_SERVER_ERROR.ownOrchestrator);
  }

  url.hash = '';
  return url.href;
}

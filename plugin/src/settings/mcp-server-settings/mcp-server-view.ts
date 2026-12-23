import type { McpServerStatus } from '../../../../core/src/contracts/mcp-servers.ts';
import { MCP_SERVER_TEXT, OUTDATED_BRIDGE_ERROR } from './mcp-server-settings-constants.ts';

/** "On, 4 tools · signed in · https://example.com/mcp" */
export function serverDetail(server: McpServerStatus): string {
  const { enabled, tools, hasToken, url } = server;
  return [serverState(enabled, tools), ...(hasToken ? [accessText(server)] : []), url].join(' · ');
}

function accessText({ hasSignIn, needsSignIn, unencrypted }: McpServerStatus): string {
  if (needsSignIn) return MCP_SERVER_TEXT.signInOver;
  if (hasSignIn) return unencrypted ? MCP_SERVER_TEXT.signInUnencrypted : MCP_SERVER_TEXT.signIn;

  return unencrypted ? MCP_SERVER_TEXT.tokenUnencrypted : MCP_SERVER_TEXT.token;
}

function serverState(enabled: boolean, tools: readonly string[] | undefined): string {
  if (!enabled) return MCP_SERVER_TEXT.off;

  return tools ? MCP_SERVER_TEXT.toolCount(tools.length) : MCP_SERVER_TEXT.notChecked;
}

/** Explains why the list of servers could not be read. */
export function serverListFailure(error: unknown): string {
  const isOutdated = error instanceof Error && OUTDATED_BRIDGE_ERROR.test(error.message);
  return isOutdated ? MCP_SERVER_TEXT.outdatedBridge : MCP_SERVER_TEXT.offlineBridge;
}

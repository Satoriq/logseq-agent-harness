import { ToolInputError } from '../tool-contracts/index.ts';
import { isSameServerName } from '../../mcp/server-connections/index.ts';
import type { McpServer, McpServers, McpTool } from '../../mcp/server-connections/index.ts';
import { MCP_TOOL_ERROR } from './mcp-server-tools-constants.ts';

export async function findServer(servers: McpServers, name: string): Promise<McpServer> {
  const enabled = await servers.enabled();
  const server = enabled.find((candidate) => isSameServerName(candidate.name, name.trim()));
  if (!server) throw new ToolInputError(MCP_TOOL_ERROR.unknownServer(enabled.map((candidate) => candidate.name)));

  return server;
}

export async function toolNamed(servers: McpServers, server: McpServer, name: string): Promise<McpTool> {
  const tool = (await servers.tools(server)).find((candidate) => candidate.name === name);
  if (!tool) throw new ToolInputError(MCP_TOOL_ERROR.unknownTool);

  return tool;
}

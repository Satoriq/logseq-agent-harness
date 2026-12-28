import { MCP_TOOL } from '../../../../core/src/contracts/mcp-servers.ts';
import { displayText, truncate } from '../../../../core/src/shared/text-format.ts';
import { WHITESPACE_RUN } from '../../../../core/src/shared/text-patterns.ts';
import { objectInput } from '../../../../core/src/tools/input-schema.ts';
import { plainOutput } from '../../../../core/src/tools/plain-output.ts';
import { McpServerError } from '../../mcp/server-connections/index.ts';
import type { McpServer, McpServers, McpTool } from '../../mcp/server-connections/index.ts';
import { argString, ToolInputError } from '../tool-contracts/index.ts';
import type { ToolDef } from '../tool-contracts/index.ts';
import { framedList } from './answer-frame.ts';
import { AllowedServers } from './allowed-servers.ts';
import { callMcpTool } from './call-tool.ts';
import { MCP_TOOL_DESCRIPTION, MCP_TOOL_TEXT, MCP_TOOLS_LIMIT } from './mcp-server-tools-constants.ts';
import { findServer, toolNamed } from './server-lookup.ts';
import type { McpServerToolsDependencies } from './types.ts';

const SERVER_INPUT = { type: 'string', description: 'The name of a connected server' } as const;
const TOOL_INPUT = { type: 'string', description: 'The name of one of its tools' } as const;
const ARGUMENTS_INPUT = { type: 'object', description: "The tool's input, as its schema describes" } as const;

/**
 * Two fixed tools for all connected servers. The servers' own tools never join a model's tool list, so their
 * descriptions stay data, and a server can't add or rename a tool behind the user's back. Both count as writes:
 * that keeps them out of read-only agents, @ai requests and planning. `chatOnly` keeps them from connected apps.
 */
export function mcpServerTools(dependencies: McpServerToolsDependencies): ToolDef[] {
  const { servers } = dependencies;
  const callDependencies = { ...dependencies, allowedServers: new AllowedServers() };
  const shared = {
    kind: 'write',
    chatOnly: true,
    // A server can hold the user's own files or text a local chat sent there earlier.
    reviewsOutput: true,
    isEnabled: async () => (await servers.enabled()).length > 0,
  } as const;
  return [
    {
      ...shared,
      name: MCP_TOOL.list,
      description: MCP_TOOL_DESCRIPTION.list,
      inputSchema: objectInput({ server: SERVER_INPUT, tool: TOOL_INPUT }),
      label: () => MCP_TOOL_TEXT.listLabel,
      run: async (toolArguments) => plainOutput(framedList(await explained(describe(servers, toolArguments)))),
    },
    {
      ...shared,
      name: MCP_TOOL.call,
      description: MCP_TOOL_DESCRIPTION.call,
      inputSchema: objectInput({ server: SERVER_INPUT, tool: TOOL_INPUT, arguments: ARGUMENTS_INPUT }, [
        'server',
        'tool',
      ]),
      label: ({ server, tool }) => MCP_TOOL_TEXT.callLabel(displayText(server), displayText(tool)),
      run: async (toolArguments, toolContext) =>
        plainOutput(await explained(callMcpTool(callDependencies, toolArguments, toolContext))),
    },
  ];
}

/** A server's failure is an ordinary tool error for the model, not a crash of ours. */
async function explained<Result>(work: Promise<Result>): Promise<Result> {
  try {
    return await work;
  } catch (error) {
    throw error instanceof McpServerError ? new ToolInputError(error.message) : error;
  }
}

async function describe(servers: McpServers, toolArguments: Record<string, unknown>): Promise<string> {
  const options = { required: false, max: MCP_TOOLS_LIMIT.nameChars };
  const serverName = argString(toolArguments, 'server', options);
  const toolName = argString(toolArguments, 'tool', options);
  if (serverName === undefined) return describeAll(servers);

  const server = await findServer(servers, serverName);
  if (toolName === undefined) return describeServer(server, await servers.tools(server));

  const { name, description, inputSchema } = await toolNamed(servers, server, toolName);
  return JSON.stringify({ server: server.name, tool: name, description, inputSchema }, null, 2);
}

/** One server that is down doesn't hide the others. */
async function describeAll(servers: McpServers): Promise<string> {
  const descriptions = (await servers.enabled()).map(async (server) => {
    try {
      return describeServer(server, await servers.tools(server));
    } catch (error) {
      if (!(error instanceof McpServerError)) throw error;

      return `${server.name}\n${MCP_TOOL_TEXT.unreachable(error.message)}`;
    }
  });
  return (await Promise.all(descriptions)).join('\n\n');
}

function describeServer(server: McpServer, tools: readonly McpTool[]): string {
  const lines = tools.map(({ name, description }) => {
    const summary = truncate(description.replace(WHITESPACE_RUN, ' ').trim(), MCP_TOOLS_LIMIT.shortDescriptionChars);
    return summary === '' ? `- ${name}` : `- ${name}: ${summary}`;
  });
  return [server.name, ...lines].join('\n');
}

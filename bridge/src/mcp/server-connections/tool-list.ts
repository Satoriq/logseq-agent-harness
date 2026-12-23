import { readList, readRecord, readText } from '../../../../core/src/shared/field-readers.ts';
import type { Data } from '../../../../core/src/shared/field-readers.ts';
import { INVISIBLE_CHARACTERS } from '../../../../core/src/shared/inert-text.ts';
import { McpServerError } from './mcp-server-error.ts';
import type { McpRemote } from './mcp-remote.ts';
import { MCP_LIMIT, MCP_SERVER_ERROR } from './server-connections-constants.ts';
import { readHeaderParameters } from './tool-headers.ts';
import type { McpTool } from './types.ts';

/** Visible ASCII only, so a name on a card is the name that is called. */
const TOOL_NAME = /^[\x21-\x7e]{1,128}$/u;
/** Together these name Logseq's own server, whatever its port. */
const LOGSEQ_TOOLS = ['listPages', 'getPage', 'upsertNodes'] as const;

function readTool(value: unknown): McpTool[] {
  const data = readRecord(value);
  const name = readText(data.name);
  if (name === undefined || !TOOL_NAME.test(name)) return [];

  const inputSchema = readRecord(data.inputSchema);
  const headerParameters = readHeaderParameters(inputSchema);
  if (!headerParameters) return [];

  const description = (readText(data.description) ?? '').replace(INVISIBLE_CHARACTERS, '');
  return [{ name, description, inputSchema, headerParameters }];
}

/** Every tool the server offers. Unusable definitions are left out, and Logseq's own server is refused. */
export async function fetchTools(remote: McpRemote, signal: AbortSignal): Promise<McpTool[]> {
  const tools: McpTool[] = [];
  let cursor: string | undefined;

  for (let page = 0; page < MCP_LIMIT.toolPages; page += 1) {
    const params: Data = cursor === undefined ? {} : { cursor };
    const result = await remote.request({ method: 'tools/list', params, signal });
    if (!Array.isArray(result.tools)) throw new McpServerError(MCP_SERVER_ERROR.notMcp);

    tools.push(...readList(result.tools).flatMap(readTool));
    cursor = readText(result.nextCursor);
    if (cursor === undefined || tools.length >= MCP_LIMIT.tools) break;
  }

  const names = new Set(tools.map(({ name }) => name));
  if (LOGSEQ_TOOLS.every((name) => names.has(name))) throw new McpServerError(MCP_SERVER_ERROR.logseq);

  return tools.slice(0, MCP_LIMIT.tools);
}

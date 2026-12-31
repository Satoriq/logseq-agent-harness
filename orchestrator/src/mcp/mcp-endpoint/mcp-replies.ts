import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import { objectInput } from '../../../../core/src/tools/input-schema.ts';
import type { ToolResult } from '../../tools/tool-runner/index.ts';
import { JSON_RPC_ERROR } from '../json-rpc.ts';
import type { McpReply } from './types.ts';

export const CHECK_CHANGE = 'check_change';
export const CHECK_CHANGE_DEF = {
  name: CHECK_CHANGE,
  description: "Result of a change that was still waiting for the user's approval. Waits a little, then answers.",
  inputSchema: objectInput({ id: { type: 'string', description: 'The id from the "still waiting" answer.' } }, ['id']),
};

export function stillWaiting(id: string): unknown {
  const text =
    "Not applied yet: this change is waiting for the user's approval on a card in Logseq's AI panel. Tell them to look there. " +
    `Don't make this change again: if they approve it, it goes in by itself. To learn the result, call ${CHECK_CHANGE} with id "${id}".`;
  return { content: [{ type: 'text', text }] };
}

/** MCP image blocks keep image bytes out of the text/context stream. */
export function toolContent(result: ToolResult): unknown {
  return {
    content: [
      { type: 'text', text: result.text },
      ...(result.images ?? []).map((image) => ({ type: 'image', data: image.data, mimeType: image.mimeType })),
    ],
  };
}

export function rpcResult(id: string | number | null | undefined, result: unknown): McpReply {
  return { status: HTTP_STATUS.ok, body: { jsonrpc: '2.0', id: id ?? null, result } };
}

export function rpcError(id: string | number | null, code: number, message: string): unknown {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

export function invalidRequest(message: string): McpReply {
  return { status: HTTP_STATUS.badRequest, body: rpcError(null, JSON_RPC_ERROR.invalidRequest, message) };
}

export function toolError(message: string): unknown {
  return { content: [{ type: 'text', text: `Error: ${message}` }], isError: true };
}

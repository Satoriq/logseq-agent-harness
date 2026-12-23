import { McpServerError } from './mcp-server-error.ts';
import { MCP_LIMIT, MCP_SERVER_ERROR } from './server-connections-constants.ts';

/** The same answer, which fails as soon as it is longer than an answer may be. */
export function withSizeLimit(response: Response): Response {
  if (!response.body) return response;

  let receivedBytes = 0;
  const limiter = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      receivedBytes += chunk.byteLength;
      if (receivedBytes > MCP_LIMIT.responseBytes) controller.error(new McpServerError(MCP_SERVER_ERROR.tooLarge));
      else controller.enqueue(chunk);
    },
  });
  return new Response(response.body.pipeThrough(limiter), { headers: response.headers });
}

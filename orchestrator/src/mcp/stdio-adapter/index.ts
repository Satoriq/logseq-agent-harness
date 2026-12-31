import { request } from 'node:http';
import { createInterface } from 'node:readline';
import type { StdioAnswer, StdioOptions } from './types.ts';
import { JSON_RPC_ERROR } from '../json-rpc.ts';
import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';

/**
 * MCP over stdio, for apps that start a local program (Claude Desktop, Codex). Every JSON-RPC
 * line goes to the running orchestrator's /mcp with this app's token, and the answer comes back as
 * one line. There's no logic here on purpose: the tools and the privacy filter stay in the
 * orchestrator, and this program never touches the graph.
 */

export const ORCHESTRATOR_DOWN =
  "The Logseq AI orchestrator isn't running. Start it with: node bin/logseq-ai-orchestrator.ts agent restart";
export const NOT_CONNECTED =
  'This connection to Logseq AI was removed. To use it again, open the plugin settings of Logseq AI and press ' +
  'Connect under "Connected apps".';

const PING_MS = 60_000;
const PING_TIMEOUT_MS = 5_000;

/** An open stdio connection can outlive the last Logseq window. No output goes to the client. */
async function keepSessionAlive(options: StdioOptions): Promise<void> {
  const token = await options.token();
  if (!token) return;

  const response = await fetch(`http://127.0.0.1:${options.port}/mcp`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 'session', method: 'ping' }),
    signal: AbortSignal.timeout(PING_TIMEOUT_MS),
    redirect: 'error',
  });
  await response.body?.cancel();
}

function startHeartbeat(options: StdioOptions): NodeJS.Timeout | undefined {
  if (options.keepsOrchestratorRunning === false) return undefined;

  return setInterval(() => void keepSessionAlive(options).catch(() => undefined), PING_MS).unref();
}

/** node:http rather than fetch: fetch gives up on a response after 5 minutes. */
function postToOrchestrator(port: number, token: string, body: string): Promise<StdioAnswer> {
  return new Promise((resolve, reject) => {
    const httpRequest = request(
      {
        host: '127.0.0.1',
        port,
        method: 'POST',
        path: '/mcp',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(body),
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () =>
          resolve({ status: response.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8') }),
        );
        response.on('error', reject);
      },
    );
    httpRequest.on('error', reject);
    httpRequest.end(body);
  });
}

export async function runStdio(options: StdioOptions): Promise<void> {
  const send = (message: unknown): void => {
    options.output.write(`${JSON.stringify(message)}\n`);
  };

  const fail = (id: unknown, code: number, message: string): void =>
    send({ jsonrpc: '2.0', id, error: { code, message } });

  const forward = async (line: string): Promise<void> => {
    let id: unknown;

    try {
      id = (JSON.parse(line) as { id?: unknown } | null)?.id;
    } catch {
      return fail(null, JSON_RPC_ERROR.parse, 'not valid JSON');
    }

    // Notifications have no id and get no answer, whatever happens to them.
    const answer = (message: string): void => {
      if (id !== undefined) fail(id, JSON_RPC_ERROR.server, message);
    };

    const token = await options.token();
    if (!token) return answer(NOT_CONNECTED);

    let reply: StdioAnswer;

    try {
      reply = await postToOrchestrator(options.port, token, line);
    } catch {
      return answer(ORCHESTRATOR_DOWN);
    }

    if (reply.status === HTTP_STATUS.unauthorized) return answer(NOT_CONNECTED);
    if (id === undefined) return;

    try {
      const parsed = JSON.parse(reply.text) as { jsonrpc?: unknown } | null;
      if (parsed?.jsonrpc === '2.0') return send(parsed);
    } catch {
      // Not JSON-RPC: answered below.
    }

    answer(`The orchestrator answered with status ${reply.status}.`);
  };

  // Requests run side by side, so a slow tool call doesn't hold up a ping.
  const pending = new Set<Promise<void>>();

  const heartbeat = startHeartbeat(options);

  try {
    for await (const line of createInterface({ input: options.input, crlfDelay: Infinity })) {
      if (line.trim() === '') continue;

      const pendingRequest: Promise<void> = forward(line).finally(() => pending.delete(pendingRequest));
      pending.add(pendingRequest);
    }
  } finally {
    clearInterval(heartbeat);
  }

  await Promise.all(pending);
}

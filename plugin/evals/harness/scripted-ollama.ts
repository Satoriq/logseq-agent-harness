import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { HTTP_STATUS } from '../../../core/src/contracts/http-status.ts';
import { FAR_MODELS, FAR_SERVER, LOCAL_MODEL } from './harness-constants.ts';
import { readBody, sendJson, startServer, stopServer } from './local-server.ts';
import { readLocalRequest } from './model-request.ts';
import { RequestQueue } from './request-queue.ts';
import type { ModelBlock } from './request-queue.ts';

/**
 * Stands in for Ollama, the program that runs models on this Mac. Such a model may read notes that no cloud model
 * may, so this is how a check finds out what becomes of those words afterwards.
 */

const CHAT_PATH = '/api/chat';
const LINES_HEADERS = { 'content-type': 'application/x-ndjson' };

/** What Ollama says about the models it has: one that can chat and use tools, and that is in memory already. */
const CATALOG: Readonly<Record<string, unknown>> = {
  '/api/tags': { models: [{ name: LOCAL_MODEL }, ...FAR_MODELS.map((name) => ({ name, remote_host: FAR_SERVER }))] },
  '/api/show': { capabilities: ['completion', 'tools'] },
  '/api/ps': { models: [{ name: LOCAL_MODEL }] },
};

function answerLine(blocks: readonly ModelBlock[]): string {
  const calls = blocks.flatMap((block) =>
    block.type === 'tool_use' ? [{ function: { name: block.name, arguments: block.input } }] : [],
  );
  const content = blocks.map((block) => (block.type === 'text' ? block.text : '')).join('');
  const message = { role: 'assistant', content, ...(calls.length > 0 ? { tool_calls: calls } : {}) };
  return `${JSON.stringify({ message, done: true })}\n`;
}

export class ScriptedOllama extends RequestQueue {
  readonly url: string;
  readonly #server: Server;

  private constructor(server: Server, url: string) {
    super();
    this.#server = server;
    this.url = url;
    server.on('request', (incoming: IncomingMessage, response: ServerResponse) => {
      void this.#receive(incoming, response);
    });
  }

  static async start(): Promise<ScriptedOllama> {
    const { server, url } = await startServer();
    return new ScriptedOllama(server, url);
  }

  async #receive(incoming: IncomingMessage, response: ServerResponse): Promise<void> {
    const text = await readBody(incoming);

    if (incoming.url !== CHAT_PATH) {
      sendJson(response, HTTP_STATUS.ok, CATALOG[incoming.url ?? ''] ?? {});
      return;
    }

    const request = readLocalRequest(text);

    const answer = (blocks: readonly ModelBlock[]): void => {
      response.writeHead(HTTP_STATUS.ok, LINES_HEADERS);
      response.end(answerLine(blocks));
    };

    this.hand({ request, answer, refuse: ({ status, message }) => sendJson(response, status, { error: message }) });
  }

  close(): void {
    stopServer(this.#server);
  }
}

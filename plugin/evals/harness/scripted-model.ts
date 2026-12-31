import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { HTTP_STATUS } from '../../../core/src/contracts/http-status.ts';
import { EMPTY_TEXT_BLOCK } from './harness-constants.ts';
import { readBody, sendJson, startServer, stopServer } from './local-server.ts';
import { readModelRequest } from './model-request.ts';
import { RequestQueue } from './request-queue.ts';
import type { ModelBlock, ModelFailure } from './request-queue.ts';

/**
 * Stands in for Claude's servers on this Mac. The real `claude` program talks to it as to the real ones, and a
 * check says what the model answers. So the whole way from the panel through the Orchestrator, Claude Code and the
 * tools runs as it does for the user, without a model and without your Claude plan.
 */

const MESSAGES_PATH = '/v1/messages';
const COUNT_PATH = 'count_tokens';
const STREAM_HEADERS = { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' };
const FAKE_TOKENS = 100;

type StreamEvent = { type: string } & Record<string, unknown>;

function blockEvents(block: ModelBlock, index: number): StreamEvent[] {
  const [start, delta] =
    block.type === 'text'
      ? [EMPTY_TEXT_BLOCK, { type: 'text_delta', text: block.text }]
      : [
          { type: 'tool_use', id: block.id, name: block.name, input: {} },
          { type: 'input_json_delta', partial_json: JSON.stringify(block.input) },
        ];
  return [
    { type: 'content_block_start', index, content_block: start },
    { type: 'content_block_delta', index, delta },
    { type: 'content_block_stop', index },
  ];
}

function answerEvents(blocks: readonly ModelBlock[], model: string): StreamEvent[] {
  const stopReason = blocks.some(({ type }) => type === 'tool_use') ? 'tool_use' : 'end_turn';
  const usage = { input_tokens: FAKE_TOKENS, output_tokens: 1 };
  const message = { id: `msg_${Date.now()}`, type: 'message', role: 'assistant', model, content: [], usage };
  return [
    { type: 'message_start', message: { ...message, stop_reason: null, stop_sequence: null } },
    ...blocks.flatMap(blockEvents),
    { type: 'message_delta', delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 1 } },
    { type: 'message_stop' },
  ];
}

function sendStream(response: ServerResponse, events: readonly StreamEvent[]): void {
  response.writeHead(HTTP_STATUS.ok, STREAM_HEADERS);
  response.end(events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''));
}

export class ScriptedModel extends RequestQueue {
  readonly url: string;
  /** Every request as it came in, also those for a title or from a helper. Nothing else leaves the Mac. */
  readonly received: string[] = [];
  readonly #server: Server;

  private constructor(server: Server, url: string) {
    super();
    this.#server = server;
    this.url = url;
    server.on('request', (incoming: IncomingMessage, response: ServerResponse) => {
      void this.#receive(incoming, response);
    });
  }

  static async start(): Promise<ScriptedModel> {
    const { server, url } = await startServer();
    return new ScriptedModel(server, url);
  }

  async #receive(incoming: IncomingMessage, response: ServerResponse): Promise<void> {
    const text = await readBody(incoming);

    if (incoming.url?.startsWith(MESSAGES_PATH) !== true || incoming.url.includes(COUNT_PATH)) {
      sendJson(response, HTTP_STATUS.ok, { input_tokens: FAKE_TOKENS });
      return;
    }

    this.received.push(text);
    const request = readModelRequest(text);
    const answer = (blocks: readonly ModelBlock[]): void => sendStream(response, answerEvents(blocks, request.model));

    const refuse = ({ status, ...error }: ModelFailure): void => {
      sendJson(response, status, { type: 'error', error });
    };

    this.hand({ request, answer, refuse });
  }

  close(): void {
    stopServer(this.#server);
  }
}

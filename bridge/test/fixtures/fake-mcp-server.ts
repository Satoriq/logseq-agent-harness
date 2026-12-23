import { createServer } from 'node:http';
import type { IncomingHttpHeaders, IncomingMessage, Server, ServerResponse } from 'node:http';

export type FakeMcpRequest = { headers: IncomingHttpHeaders; body: any };
type Rpc = { status?: number; result?: unknown; error?: unknown };

const SESSION = 'session-1';
export const ECHO_TOOL = {
  name: 'echo',
  description: 'Repeats the text.',
  inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
};

/** An MCP server over HTTP. `current` has no handshake (2026-07-28); `handshake` wants `initialize` and a session. */
export class FakeMcpServer {
  readonly requests: FakeMcpRequest[] = [];
  era: 'current' | 'handshake' = 'current';
  streams = false;
  token: string | null = null;
  /** The WWW-Authenticate header of a refusal. */
  challenge: string | null = null;
  refusalStatus = 401;
  /** What GET answers, by path. */
  readonly documents = new Map<string, unknown>();
  tools: unknown[] = [ECHO_TOOL];
  /** Answers tools/call. By default it repeats the text. */
  answer: (params: any) => Rpc = ({ arguments: input }) => ({
    result: { content: [{ type: 'text', text: input.text }] },
  });
  /** Replaces the whole HTTP answer. */
  raw: ((response: ServerResponse) => void) | null = null;
  #sessionId = SESSION;
  #server: Server | null = null;

  async start(): Promise<string> {
    this.#server = createServer((request, response) => void this.#handle(request, response));
    await new Promise<void>((resolve) => this.#server?.listen(0, '127.0.0.1', resolve));
    const address = this.#server.address();
    if (address === null || typeof address === 'string') throw new Error('no port');
    return `http://127.0.0.1:${address.port}/mcp`;
  }

  async stop(): Promise<void> {
    this.#server?.closeAllConnections();
    await new Promise((resolve) => this.#server?.close(resolve));
  }

  /** As after a restart of the server: old sessions are unknown. */
  forgetSessions(): void {
    this.#sessionId = `session-${Math.random()}`;
  }

  calls(method: string): FakeMcpRequest[] {
    return this.requests.filter(({ body }) => body.method === method);
  }

  async #handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (request.method === 'GET') {
      const document = this.documents.get(request.url ?? '');
      response.writeHead(document ? 200 : 404, { 'content-type': 'application/json' });
      return void response.end(JSON.stringify(document ?? {}));
    }
    let text = '';
    for await (const chunk of request) text += String(chunk);
    const body = JSON.parse(text);
    this.requests.push({ headers: request.headers, body });
    if (this.raw) return this.raw(response);
    if (this.token !== null && request.headers.authorization !== `Bearer ${this.token}`) {
      return void response
        .writeHead(this.refusalStatus, this.challenge ? { 'www-authenticate': this.challenge } : {})
        .end();
    }
    if (body.id === undefined) return void response.writeHead(202).end();
    const { status = 200, ...reply } = this.#reply(request.headers, body);
    const message = JSON.stringify({ jsonrpc: '2.0', id: body.id, ...reply });
    const session = body.method === 'initialize' ? { 'mcp-session-id': this.#sessionId } : {};
    if (!this.streams) {
      return void response.writeHead(status, { 'content-type': 'application/json', ...session }).end(message);
    }
    const progress = JSON.stringify({ jsonrpc: '2.0', method: 'notifications/progress', params: {} });
    response.writeHead(status, { 'content-type': 'text/event-stream', ...session });
    response.end(`: hello\n\ndata: ${progress}\n\nevent: message\ndata: ${message}\n\n`);
  }

  #reply(headers: IncomingHttpHeaders, { method, params }: any): Rpc {
    const isCurrent = headers['mcp-protocol-version'] === '2026-07-28';
    if (this.era === 'handshake') {
      if (method === 'initialize')
        return { result: { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: {} } };
      if (isCurrent) return { status: 400, error: { code: -32000, message: 'Bad Request: no session' } };
      if (headers['mcp-session-id'] !== this.#sessionId) {
        return { status: 404, error: { code: -32001, message: 'Session not found' } };
      }
    } else if (!isCurrent || headers['mcp-method'] !== method) {
      return { status: 400, error: { code: -32020, message: 'Header mismatch' } };
    }
    return method === 'tools/list' ? { result: { tools: this.tools } } : this.answer(params);
  }
}

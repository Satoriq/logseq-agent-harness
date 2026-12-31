import { randomUUID } from 'node:crypto';
import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import { INVISIBLE_CHARACTERS } from '../../../../core/src/shared/inert-text.ts';
import { readList, readRecord, readText } from '../../../../core/src/shared/field-readers.ts';
import type { Data } from '../../../../core/src/shared/field-readers.ts';
import { quoteText } from '../../../../core/src/shared/text-format.ts';
import { MAX_ERROR_TEXT_CHARS } from '../../../../core/src/shared/text-limits.ts';
import { ORCHESTRATOR_NAME, ORCHESTRATOR_VERSION } from '../../configuration/orchestrator-configuration/index.ts';
import { postMcpMessage } from './mcp-http.ts';
import type { McpReply, McpTarget } from './mcp-http.ts';
import { McpServerError } from './mcp-server-error.ts';
import { MCP_SERVER_ERROR } from './server-connections-constants.ts';
import { encodeHeaderValue } from './tool-headers.ts';

const CURRENT_VERSION = '2026-07-28';
/** Versions with an `initialize` handshake, newest first. Most servers still use one of these. */
const HANDSHAKE_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'] as const;
const HEADER_MISMATCH = -32020;
const MISSING_CAPABILITY = -32021;
const UNSUPPORTED_VERSION = -32022;
/** Only a server of the current version knows these. */
const CURRENT_VERSION_ERRORS: ReadonlySet<unknown> = new Set([
  HEADER_MISMATCH,
  MISSING_CAPABILITY,
  UNSUPPORTED_VERSION,
]);
const COMPLETE = 'complete';
const META = 'io.modelcontextprotocol';
const CLIENT = { name: ORCHESTRATOR_NAME, version: ORCHESTRATOR_VERSION } as const;
const VERSION_HEADER = 'mcp-protocol-version';

export type McpRequest = {
  method: 'tools/list' | 'tools/call';
  params: Data;
  signal: AbortSignal;
  /** Only for servers of the current version. */
  headers?: Record<string, string>;
};

type Session = { version: string; id: string | null };

/**
 * Speaks to one server over Streamable HTTP. It tries the current MCP version, which has no handshake, and
 * falls back to `initialize` for older servers. The first request must be tools/list: it can safely run twice.
 */
export class McpRemote {
  readonly #target: McpTarget;
  #era: 'unknown' | 'current' | 'handshake' = 'unknown';
  #session: Session | null = null;

  constructor(target: McpTarget) {
    this.#target = target;
  }

  async request(request: McpRequest): Promise<Data> {
    if (this.#era !== 'handshake') {
      const reply = await this.#sendCurrent(request);

      if (this.#era === 'current' || !isOlderServer(reply)) {
        const result = readResult(reply);
        this.#era = 'current';
        return result;
      }
    }

    const result = readResult(await this.#sendInSession(request));
    this.#era = 'handshake';
    return result;
  }

  #sendCurrent({ method, params, signal, headers }: McpRequest): Promise<McpReply> {
    const name = readText(params.name);
    return postMcpMessage(this.#target, {
      signal,
      headers: {
        ...headers,
        [VERSION_HEADER]: CURRENT_VERSION,
        'mcp-method': method,
        ...(name === undefined ? {} : { 'mcp-name': encodeHeaderValue(name) }),
      },
      body: rpcMessage(method, {
        ...params,
        _meta: {
          [`${META}/protocolVersion`]: CURRENT_VERSION,
          [`${META}/clientInfo`]: CLIENT,
          [`${META}/clientCapabilities`]: {},
        },
      }),
    });
  }

  async #sendInSession(request: McpRequest): Promise<McpReply> {
    const session = this.#session ?? (await this.#openSession(request.signal));
    const reply = await this.#sendWith(session, request);
    // The server forgot the session, so it did not run the request either: one new session, one more try.
    if (reply.status !== HTTP_STATUS.notFound || session.id === null) return reply;

    return this.#sendWith(await this.#openSession(request.signal), request);
  }

  #sendWith(session: Session, { method, params, signal }: McpRequest): Promise<McpReply> {
    return postMcpMessage(this.#target, {
      signal,
      headers: sessionHeaders(session),
      body: rpcMessage(method, params),
    });
  }

  async #openSession(signal: AbortSignal): Promise<Session> {
    const reply = await postMcpMessage(this.#target, {
      signal,
      headers: {},
      body: rpcMessage('initialize', {
        protocolVersion: HANDSHAKE_VERSIONS[0],
        capabilities: {},
        clientInfo: CLIENT,
      }),
    });
    const version = readText(readResult(reply).protocolVersion);

    if (!HANDSHAKE_VERSIONS.some((supported) => supported === version) || version === undefined) {
      throw new McpServerError(MCP_SERVER_ERROR.version);
    }

    const session = { version, id: reply.sessionId };
    await postMcpMessage(this.#target, {
      signal,
      headers: sessionHeaders(session),
      body: { jsonrpc: '2.0', method: 'notifications/initialized' },
    });
    this.#session = session;
    return session;
  }
}

function rpcMessage(method: string, params: Data): Data {
  return { jsonrpc: '2.0', id: randomUUID(), method, params };
}

function sessionHeaders({ version, id }: Session): Record<string, string> {
  return { [VERSION_HEADER]: version, ...(id === null ? {} : { 'mcp-session-id': id }) };
}

/** No answer, or an error that a server of the current version would not give to its own version. */
function isOlderServer({ message }: McpReply): boolean {
  if (message && 'result' in message) return false;

  const { code, data } = readRecord(message?.error);
  if (!CURRENT_VERSION_ERRORS.has(code)) return true;

  const supported = readList(readRecord(data).supported);
  return code === UNSUPPORTED_VERSION && HANDSHAKE_VERSIONS.some((version) => supported.includes(version));
}

function readResult({ status, message }: McpReply): Data {
  if (!message) {
    throw new McpServerError(status === HTTP_STATUS.ok ? MCP_SERVER_ERROR.notMcp : MCP_SERVER_ERROR.status(status));
  }

  if ('error' in message) {
    const { code, message: words } = readRecord(message.error);
    if (code === UNSUPPORTED_VERSION) throw new McpServerError(MCP_SERVER_ERROR.version);

    const visibleWords = (readText(words) ?? '').replace(INVISIBLE_CHARACTERS, '');
    throw new McpServerError(MCP_SERVER_ERROR.reported(quoteText(visibleWords, MAX_ERROR_TEXT_CHARS)));
  }

  const result = readRecord(message.result);
  if ((result.resultType ?? COMPLETE) !== COMPLETE) throw new McpServerError(MCP_SERVER_ERROR.needsInput);

  return result;
}

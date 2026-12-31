import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import { isRecord } from '../../../../core/src/shared/guards.ts';
import type { Data } from '../../../../core/src/shared/field-readers.ts';
import { iterateServerSentEvents } from '../../providers/api-stream-utils.ts';
import { readChallenge } from '../server-sign-in/index.ts';
import { McpAccessError, McpServerError } from './mcp-server-error.ts';
import { withSizeLimit } from './response-limit.ts';
import { MCP_SERVER_ERROR } from './server-connections-constants.ts';
import type { McpAccess } from './types.ts';

const CONTENT_TYPE = { json: 'application/json', events: 'text/event-stream' } as const;
const SESSION_HEADER = 'mcp-session-id';
const CHALLENGE_HEADER = 'www-authenticate';
const TIMEOUT_ERROR = 'TimeoutError';

export type McpTarget = { url: string; access: McpAccess };
export type McpPost = { body: Data; headers: Record<string, string>; signal: AbortSignal };
/** `message` is the JSON-RPC answer, or null when there was none. */
export type McpReply = { status: number; message: Data | null; sessionId: string | null };

/** Sends one JSON-RPC message. A refused message did not run, so it is sent once more with a renewed token. */
export async function postMcpMessage({ url, access }: McpTarget, post: McpPost): Promise<McpReply> {
  const token = await access.token();

  try {
    return await sendMessage({ url, token }, post);
  } catch (error) {
    if (!(error instanceof McpAccessError)) throw error;

    if (!error.challenge.isScopeMissing && (await access.renew(token))) {
      return sendMessage({ url, token: await access.token() }, post);
    }

    access.refused(error.challenge);
    throw error;
  }
}

/** Redirects are refused: the token and the text are for this address only. */
async function sendMessage({ url, token }: { url: string; token: string | null }, post: McpPost): Promise<McpReply> {
  try {
    const response = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      signal: post.signal,
      headers: {
        ...post.headers,
        'content-type': CONTENT_TYPE.json,
        accept: `${CONTENT_TYPE.json}, ${CONTENT_TYPE.events}`,
        ...(token === null ? {} : { authorization: `Bearer ${token}` }),
      },
      body: JSON.stringify(post.body),
    });
    return await readReply(response, post.body.id);
  } catch (error) {
    throw describeFailure(error, post.signal);
  }
}

async function readReply(response: Response, id: unknown): Promise<McpReply> {
  const { status } = response;

  if (status === HTTP_STATUS.unauthorized || status === HTTP_STATUS.forbidden) {
    await response.body?.cancel();
    const challenge = readChallenge(response.headers.get(CHALLENGE_HEADER));
    const canSignIn = status === HTTP_STATUS.unauthorized || challenge.isScopeMissing;
    throw canSignIn
      ? new McpAccessError(MCP_SERVER_ERROR.refused, challenge)
      : new McpServerError(MCP_SERVER_ERROR.refused);
  }

  const message = id === undefined ? await discard(response) : await readAnswer(withSizeLimit(response), id);
  return { status, message, sessionId: response.headers.get(SESSION_HEADER) };
}

async function discard(response: Response): Promise<null> {
  await response.body?.cancel();
  return null;
}

/** The answer to our request. A stream can carry progress messages before it. */
async function readAnswer(response: Response, id: unknown): Promise<Data | null> {
  if (response.headers.get('content-type')?.includes(CONTENT_TYPE.events)) {
    for await (const message of iterateServerSentEvents(response)) {
      if (isAnswer(message) && message.id === id) return message;
    }

    return null;
  }

  const message = parseJson(await response.text());
  return isRecord(message) && isAnswer(message) ? message : null;
}

function isAnswer(message: Data): boolean {
  return message.jsonrpc === '2.0' && ('result' in message || 'error' in message);
}

/** An error page is often HTML, which only means that there is no answer. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Never the raw error: it can hold the address with a key in it. */
function describeFailure(error: unknown, signal: AbortSignal): Error {
  if (error instanceof McpServerError) return error;
  if (error instanceof SyntaxError) return new McpServerError(MCP_SERVER_ERROR.notMcp);

  const isTimeout = signal.reason instanceof Error && signal.reason.name === TIMEOUT_ERROR;
  return new McpServerError(isTimeout ? MCP_SERVER_ERROR.timeout : MCP_SERVER_ERROR.unreachable);
}

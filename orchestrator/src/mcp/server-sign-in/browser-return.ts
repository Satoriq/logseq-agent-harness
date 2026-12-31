import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import { MCP_SIGN_IN_PATH, MCP_SIGN_IN_PORT } from '../../../../core/src/contracts/mcp-servers.ts';
import { tokenEquals } from '../../security/token-authentication/index.ts';
import { McpServerError } from '../server-connections/mcp-server-error.ts';
import { SIGN_IN_ERROR } from './server-sign-in-constants.ts';
import type { SignInService } from './types.ts';

const LOOPBACK = '127.0.0.1';
const ANY_PORT = 0;
const PAGE_HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  'content-security-policy': "default-src 'none'",
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  connection: 'close',
} as const;
const PAGE_TEXT = {
  done: 'You can close this page and go back to Logseq.',
  failed: 'The sign-in did not work. Go back to Logseq to see why.',
  unknown: 'Nothing is waiting for this page.',
} as const;

type Expected = { state: string; service: Pick<SignInService, 'issuer' | 'namesItself'> };

function answerPage(response: ServerResponse, status: number, text: string): void {
  response.writeHead(status, PAGE_HEADERS);
  response.end(`<!doctype html><meta charset="utf-8"><title>Logseq AI</title><p>${text}</p>`);
}

/** The code, once the answer is known to come from the service that was opened (RFC 9207). */
function readCode(parameters: URLSearchParams, { issuer, namesItself }: Expected['service']): string {
  const sender = parameters.get('iss');
  if (sender === null ? namesItself : sender !== issuer) throw new McpServerError(SIGN_IN_ERROR.mixUp);

  const code = parameters.get('code');
  if (parameters.has('error') || !code) throw new McpServerError(SIGN_IN_ERROR.declined);

  return code;
}

/** The parameters of the browser's return, or null for any other request, which changes nothing. */
function returnedParameters({ method, url }: IncomingMessage, state: string): URLSearchParams | null {
  const { pathname, searchParams } = new URL(url ?? '/', `http://${LOOPBACK}`);
  const isReturn = method === 'GET' && pathname === MCP_SIGN_IN_PATH;
  return isReturn && tokenEquals(searchParams.get('state') ?? '', state) ? searchParams : null;
}

function listen(server: Server, port: number): Promise<number | null> {
  return new Promise((resolve) => {
    const fail = (): void => resolve(null);
    server.once('error', fail);
    server.listen(port, LOOPBACK, () => {
      server.off('error', fail);
      resolve((server.address() as AddressInfo).port);
    });
  });
}

export type BrowserReturn = { redirectUri: string; code: Promise<string> };

/**
 * Waits on this computer for the browser to come back from the sign-in page. It listens for one sign-in only
 * and stops with `signal`. It knows no token of the Orchestrator and reaches nothing in it.
 */
export async function waitForBrowser({ state, service }: Expected, signal: AbortSignal): Promise<BrowserReturn> {
  const { promise: code, resolve, reject } = Promise.withResolvers<string>();
  const server = createServer((request, response) => {
    const parameters = returnedParameters(request, state);

    if (!parameters) {
      answerPage(response, HTTP_STATUS.notFound, PAGE_TEXT.unknown);
      return;
    }

    try {
      resolve(readCode(parameters, service));
      answerPage(response, HTTP_STATUS.ok, PAGE_TEXT.done);
    } catch (error) {
      reject(error);
      answerPage(response, HTTP_STATUS.badRequest, PAGE_TEXT.failed);
    }

    server.close();
  });
  // Waiting for a browser must not keep the Orchestrator from ending.
  server.unref();
  // Some services accept only the address the user registered, so the known port comes first.
  const port = (await listen(server, MCP_SIGN_IN_PORT)) ?? (await listen(server, ANY_PORT));
  if (port === null) throw new McpServerError(SIGN_IN_ERROR.noRoom);

  const stop = (): void => {
    server.close();
    server.closeAllConnections();
    reject(signal.reason);
  };

  if (signal.aborted) stop();
  else signal.addEventListener('abort', stop, { once: true });

  // The caller may give up before it waits for the code.
  code.catch(() => undefined);
  return { code, redirectUri: `http://${LOOPBACK}:${port}${MCP_SIGN_IN_PATH}` };
}

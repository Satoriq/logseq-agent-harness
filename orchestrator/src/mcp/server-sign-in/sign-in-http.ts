import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import { isRecord } from '../../../../core/src/shared/guards.ts';
import type { Data } from '../../../../core/src/shared/field-readers.ts';
import { McpServerError } from '../server-connections/mcp-server-error.ts';
import { withSizeLimit } from '../server-connections/response-limit.ts';
import { isEncryptedOrLocal, isLoopback } from '../server-connections/server-address.ts';
import { SIGN_IN_ERROR, SIGN_IN_LIMIT } from './server-sign-in-constants.ts';

const JSON_TYPE = 'application/json';

export type SignInPost = { body: string; headers: Record<string, string> };
export type JsonReply = { status: number; data: Data };

/**
 * An address that a server or its sign-in service named. It must be encrypted, and only a server on this
 * computer may point to this computer: another one could reach local programs through the Orchestrator that way.
 */
export function safeAddress(address: string, serverUrl: string): string {
  const url = URL.canParse(address) ? new URL(address) : null;
  const isSafe = url && isEncryptedOrLocal(url) && (!isLoopback(url) || isLoopback(new URL(serverUrl)));
  if (!isSafe || url.username !== '' || url.password !== '') throw new McpServerError(SIGN_IN_ERROR.address);

  return url.href;
}

async function readJson(response: Response): Promise<Data> {
  try {
    const value: unknown = JSON.parse(await withSizeLimit(response).text());
    return isRecord(value) ? value : {};
  } catch {
    // An error page is often HTML, which has nothing to read.
    return {};
  }
}

/** One request to a checked address. Redirects are refused: codes and secrets are for this address only. */
async function request(address: string, post?: SignInPost): Promise<JsonReply> {
  const response = await fetch(address, {
    method: post ? 'POST' : 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(SIGN_IN_LIMIT.requestTimeoutMs),
    headers: { accept: JSON_TYPE, ...post?.headers },
    ...(post ? { body: post.body } : {}),
  }).catch(() => {
    // Never the raw error: it can hold the address.
    throw new McpServerError(SIGN_IN_ERROR.unreachable);
  });
  return { status: response.status, data: await readJson(response) };
}

export async function postForJson(address: string, post: SignInPost): Promise<JsonReply> {
  return request(address, post);
}

/** The first of these addresses that has a description, or null. */
export async function firstDescription(addresses: readonly string[]): Promise<Data | null> {
  for (const address of addresses) {
    const reply = await request(address).catch(() => null);
    if (reply?.status === HTTP_STATUS.ok && Object.keys(reply.data).length > 0) return reply.data;
  }

  return null;
}

import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import { readFiniteNumber, readText } from '../../../../core/src/shared/field-readers.ts';
import type { Data } from '../../../../core/src/shared/field-readers.ts';
import { McpServerError } from '../server-connections/mcp-server-error.ts';
import { SIGN_IN_ERROR, SIGN_IN_LIMIT } from './server-sign-in-constants.ts';
import { postForJson } from './sign-in-http.ts';
import type { OAuthClient, SavedSignIn, Tokens } from './types.ts';

const VISIBLE_TOKEN = /^[\x21-\x7e]+$/;
const TOKEN_TYPE = 'bearer';
const MS_PER_SECOND = 1_000;
const REFUSED_STATUS: ReadonlySet<number> = new Set([HTTP_STATUS.badRequest, HTTP_STATUS.unauthorized]);

export type TokenRequest = Pick<SavedSignIn, 'tokenEndpoint' | 'resource' | 'client'> & {
  grant: Record<string, string>;
};

/** The service said no, so asking again with the same grant is pointless. */
export class GrantRefusedError extends McpServerError {}

function basicAuth({ id, secret }: OAuthClient): string {
  const pair = `${encodeURIComponent(id)}:${encodeURIComponent(secret ?? '')}`;
  return `Basic ${Buffer.from(pair, 'utf8').toString('base64')}`;
}

function readToken(value: unknown): string | null {
  const token = readText(value);
  return token !== undefined && token.length <= SIGN_IN_LIMIT.tokenChars && VISIBLE_TOKEN.test(token) ? token : null;
}

function readTokens(data: Data): Tokens | null {
  const accessToken = readToken(data.access_token);
  const isBearer = (readText(data.token_type) ?? TOKEN_TYPE).toLowerCase() === TOKEN_TYPE;
  if (accessToken === null || !isBearer) return null;

  const seconds = readFiniteNumber(data.expires_in);
  return {
    accessToken,
    refreshToken: readToken(data.refresh_token),
    expiresAt: seconds === undefined ? null : Date.now() + seconds * MS_PER_SECOND,
  };
}

/** Trades a code or an older token for new tokens. */
export async function requestTokens({ tokenEndpoint, resource, client, grant }: TokenRequest): Promise<Tokens> {
  const isBasic = client.method === 'client_secret_basic';
  const body = new URLSearchParams({ ...grant, resource });
  if (!isBasic) body.set('client_id', client.id);
  if (client.method === 'client_secret_post') body.set('client_secret', client.secret ?? '');

  const { status, data } = await postForJson(tokenEndpoint, {
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      ...(isBasic ? { authorization: basicAuth(client) } : {}),
    },
    body: body.toString(),
  });
  // GitHub answers 200 with an error inside.
  if (REFUSED_STATUS.has(status) || 'error' in data) throw new GrantRefusedError(SIGN_IN_ERROR.exchange);

  const tokens = status === HTTP_STATUS.ok ? readTokens(data) : null;
  if (!tokens) throw new McpServerError(SIGN_IN_ERROR.exchange);

  return tokens;
}

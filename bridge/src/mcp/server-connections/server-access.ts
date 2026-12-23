import type { McpServerStatus } from '../../../../core/src/contracts/mcp-servers.ts';
import { readFiniteNumber, readRecord, readText, requiredText } from '../../../../core/src/shared/field-readers.ts';
import {
  getLongSecret,
  isLongSecretUnencrypted,
  removeLongSecret,
  setLongSecret,
} from '../../security/keychain-secrets/index.ts';
import type { Secrets } from '../../security/keychain-secrets/index.ts';
import { SignedInSession } from '../server-sign-in/index.ts';
import type { OAuthClient, SavedSignIn } from '../server-sign-in/index.ts';
import { McpServerError } from './mcp-server-error.ts';
import { MCP_SERVER_ERROR } from './server-connections-constants.ts';
import type { McpAccess, McpServer } from './types.ts';

/** The name of a server's token or sign-in in the password store. */
function secretName(id: string): string {
  return `mcp-${id}`;
}

/** A pasted token, or none. Only the user can replace it. */
export function fixedAccess(token: string | null): McpAccess {
  return { token: () => Promise.resolve(token), renew: () => Promise.resolve(false), refused: () => undefined };
}

export function sessionAccess(session: SignedInSession): McpAccess {
  return {
    token: () => session.token(),
    renew: (usedToken) => session.renew(usedToken),
    refused: (challenge) => session.refused(challenge),
  };
}

function readClient(value: unknown): OAuthClient | null {
  const { id: rawId, secret, method } = readRecord(value);
  const id = readText(rawId);
  if (id === undefined) return null;

  const isWithSecret = method === 'client_secret_basic' || method === 'client_secret_post';
  return { id, secret: readText(secret) ?? null, method: isWithSecret ? method : 'none' };
}

/** Null for a damaged entry, which means signing in again. */
function parseSignIn(text: string | null): SavedSignIn | null {
  if (text === null) return null;

  try {
    const data = readRecord(JSON.parse(text));
    const fields = requiredText(data, ['accessToken', 'issuer', 'tokenEndpoint', 'resource']);
    const client = readClient(data.client);
    if (!fields || !client) return null;

    return {
      ...fields,
      refreshToken: readText(data.refreshToken) ?? null,
      expiresAt: readFiniteNumber(data.expiresAt) ?? null,
      scope: readText(data.scope) ?? null,
      client,
      isOwnClient: data.isOwnClient === true,
    };
  } catch {
    return null;
  }
}

/** Tokens and sign-ins of the connected servers. All of it is in the system's password store, and in memory. */
export class ServerAccess {
  readonly #secrets: Secrets;
  readonly #sessions = new Map<string, SignedInSession>();

  constructor(secrets: Secrets) {
    this.#secrets = secrets;
  }

  /** A lost token is an error: without it the server could answer as someone else's guest. */
  async of({ id, hasToken, hasSignIn }: McpServer): Promise<McpAccess> {
    if (!hasToken) return fixedAccess(null);

    const session = this.#sessions.get(id);
    if (session) return sessionAccess(session);

    const secret = await getLongSecret(this.#secrets, secretName(id));
    if (!hasSignIn && secret !== null) return fixedAccess(secret);

    const signIn = hasSignIn ? parseSignIn(secret) : null;
    if (!signIn) throw new McpServerError(MCP_SERVER_ERROR.tokenMissing);

    return sessionAccess(this.#open(id, signIn));
  }

  sessionOf(id: string): SignedInSession | undefined {
    return this.#sessions.get(id);
  }

  async saveToken(id: string, token: string): Promise<void> {
    const isSaved = await setLongSecret(this.#secrets, secretName(id), token);
    if (!isSaved) throw new McpServerError(MCP_SERVER_ERROR.tokenNotSaved);
  }

  /** Saves a new sign-in in place of an older one, and uses it from now on. */
  async saveSignIn(id: string, signIn: SavedSignIn): Promise<void> {
    await this.#sessions.get(id)?.close();
    this.#sessions.delete(id);
    await this.saveToken(id, JSON.stringify(signIn));
    this.#open(id, signIn);
  }

  async remove(id: string): Promise<void> {
    await this.#sessions.get(id)?.close();
    this.#sessions.delete(id);
    await removeLongSecret(this.#secrets, secretName(id));
  }

  async status({ id, hasToken }: McpServer): Promise<Pick<McpServerStatus, 'unencrypted' | 'needsSignIn'>> {
    const isUnencrypted = hasToken && (await isLongSecretUnencrypted(this.#secrets, secretName(id)));
    return {
      ...(isUnencrypted ? { unencrypted: true } : {}),
      ...(this.#sessions.get(id)?.needsSignIn ? { needsSignIn: true } : {}),
    };
  }

  #open(id: string, signIn: SavedSignIn): SignedInSession {
    const session = new SignedInSession(signIn, (renewed) => this.saveToken(id, JSON.stringify(renewed)));
    this.#sessions.set(id, session);
    return session;
  }
}

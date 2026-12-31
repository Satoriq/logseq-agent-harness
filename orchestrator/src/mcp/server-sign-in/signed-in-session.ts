import { McpServerError } from '../server-connections/mcp-server-error.ts';
import { joinScopes } from './challenge.ts';
import { SIGN_IN_ERROR, SIGN_IN_LIMIT } from './server-sign-in-constants.ts';
import { GrantRefusedError, requestTokens } from './token-requests.ts';
import type { OwnClient, SavedSignIn, SignInChallenge } from './types.ts';

/** Keeps one server signed in: it renews the tokens in time, and knows when only the user can help. */
export class SignedInSession {
  #signIn: SavedSignIn;
  readonly #save: (signIn: SavedSignIn) => Promise<void>;
  /** A service can end the whole sign-in when one renewal token is used twice, so there is one renewal at a time. */
  #renewal: Promise<void> | null = null;
  #saving: Promise<void> = Promise.resolve();
  #missingScope: string | null = null;
  #isOver = false;
  #isClosed = false;

  constructor(signIn: SavedSignIn, save: (signIn: SavedSignIn) => Promise<void>) {
    this.#signIn = signIn;
    this.#save = save;
  }

  /** The newest tokens: the ones it started with may have been renewed since. */
  get current(): SavedSignIn {
    return this.#signIn;
  }

  get needsSignIn(): boolean {
    return this.#isOver || this.#missingScope !== null;
  }

  /** What the next sign-in asks for: all the permissions so far and the missing ones. */
  get wantedScope(): string | null {
    return joinScopes(this.#signIn.scope, this.#missingScope);
  }

  get ownClient(): OwnClient | null {
    const { client, issuer, isOwnClient } = this.#signIn;
    return isOwnClient ? { id: client.id, secret: client.secret, issuer } : null;
  }

  async token(): Promise<string> {
    const { expiresAt } = this.#signIn;
    if (expiresAt !== null && expiresAt - SIGN_IN_LIMIT.renewEarlyMs <= Date.now()) await this.#renewOnce();

    return this.#signIn.accessToken;
  }

  /** After the server refused `usedToken`. True when there is another one to try. */
  async renew(usedToken: string | null): Promise<boolean> {
    if (this.#signIn.accessToken === usedToken) await this.#renewOnce();

    return this.#signIn.accessToken !== usedToken;
  }

  refused({ isScopeMissing, scope }: SignInChallenge): void {
    if (isScopeMissing) this.#missingScope = joinScopes(this.#missingScope, scope) ?? '';
    else this.#isOver = true;
  }

  /** Removed or replaced: a renewal on its way must not be saved after this. */
  async close(): Promise<void> {
    this.#isClosed = true;
    await this.#saving.catch(() => undefined);
  }

  async #renewOnce(): Promise<void> {
    this.#renewal ??= this.#renewNow().finally(() => {
      this.#renewal = null;
    });
    await this.#renewal;
  }

  async #renewNow(): Promise<void> {
    const { refreshToken, tokenEndpoint, resource, client } = this.#signIn;
    if (refreshToken === null || this.#isOver) throw this.#ended();

    const grant = { grant_type: 'refresh_token', refresh_token: refreshToken };
    const tokens = await requestTokens({ tokenEndpoint, resource, client, grant }).catch((error: unknown) => {
      throw error instanceof GrantRefusedError ? this.#ended() : error;
    });
    // Without a new renewal token the old one stays good.
    this.#signIn = { ...this.#signIn, ...tokens, refreshToken: tokens.refreshToken ?? refreshToken };
    if (this.#isClosed) return;

    this.#saving = this.#save(this.#signIn);
    await this.#saving;
  }

  #ended(): McpServerError {
    this.#isOver = true;
    return new McpServerError(SIGN_IN_ERROR.expired);
  }
}

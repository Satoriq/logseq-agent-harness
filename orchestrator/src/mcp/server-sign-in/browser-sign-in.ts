import { createHash, randomBytes } from 'node:crypto';
import { waitForBrowser } from './browser-return.ts';
import { signInClient } from './client-registration.ts';
import { discoverSignIn } from './discovery.ts';
import { requestTokens } from './token-requests.ts';
import type { SavedSignIn, SignInRequest } from './types.ts';

const SECRET_BYTES = 32;

export type BrowserSignIn = {
  /** The service's page, for the user's browser. */
  url: string;
  finished: Promise<SavedSignIn>;
};

function newSecret(): string {
  return randomBytes(SECRET_BYTES).toString('base64url');
}

/** OAuth 2.1 with PKCE, as MCP 2026-07-28 describes it. Nothing is opened here: the user does that. */
export async function startBrowserSignIn(
  { serverUrl, challenge, ownClient }: SignInRequest,
  signal: AbortSignal,
): Promise<BrowserSignIn> {
  const { service, resource, scope } = await discoverSignIn(serverUrl, challenge);
  const [state, verifier] = [newSecret(), newSecret()];
  const { redirectUri, code } = await waitForBrowser({ state, service }, signal);
  const client = await signInClient(service, redirectUri, ownClient);

  const url = new URL(service.authorizationEndpoint);
  const parameters = {
    response_type: 'code',
    client_id: client.id,
    redirect_uri: redirectUri,
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    resource,
    ...(scope === null ? {} : { scope }),
  };
  for (const [name, value] of Object.entries(parameters)) url.searchParams.set(name, value);

  const { issuer, tokenEndpoint } = service;

  const finish = async (): Promise<SavedSignIn> => {
    const grant = {
      grant_type: 'authorization_code',
      code: await code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    };
    const tokens = await requestTokens({ tokenEndpoint, resource, client, grant });
    return { ...tokens, issuer, tokenEndpoint, resource, scope, client, isOwnClient: ownClient !== null };
  };

  return { url: url.href, finished: finish() };
}

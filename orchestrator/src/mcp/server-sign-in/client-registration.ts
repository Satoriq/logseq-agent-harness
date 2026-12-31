import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import { readText } from '../../../../core/src/shared/field-readers.ts';
import type { Data } from '../../../../core/src/shared/field-readers.ts';
import { McpServerError } from '../server-connections/mcp-server-error.ts';
import { SIGN_IN_ERROR } from './server-sign-in-constants.ts';
import { postForJson } from './sign-in-http.ts';
import type { OAuthClient, OwnClient, SignInService, TokenAuthMethod } from './types.ts';

const APP_NAME = 'Logseq AI';
const BASIC = 'client_secret_basic';
const POST = 'client_secret_post';

function secretMethod(secret: string | null, supported: readonly string[]): TokenAuthMethod {
  if (secret === null) return 'none';

  // GitHub names no method in its description, and documents only the secret in the body.
  return supported.includes(BASIC) ? BASIC : POST;
}

function useOwnClient({ id, secret, issuer }: OwnClient, service: SignInService): OAuthClient {
  // A secret goes only to the service it belongs to.
  if (issuer !== null && issuer !== service.issuer) throw new McpServerError(SIGN_IN_ERROR.otherService);

  return { id, secret, method: secretMethod(secret, service.authMethods) };
}

/** How the service knows the Orchestrator: as the user's own app, or by registering now for this one sign-in. */
export async function signInClient(
  service: SignInService,
  redirectUri: string,
  ownClient: OwnClient | null,
): Promise<OAuthClient> {
  if (ownClient) return useOwnClient(ownClient, service);
  if (service.registrationEndpoint === null) throw new McpServerError(SIGN_IN_ERROR.needsClient);

  const { status, data } = await postForJson(service.registrationEndpoint, {
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      client_name: APP_NAME,
      application_type: 'native',
      redirect_uris: [redirectUri],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    }),
  });
  const client = status === HTTP_STATUS.ok || status === HTTP_STATUS.created ? readClient(data, service) : null;
  if (!client) throw new McpServerError(SIGN_IN_ERROR.registration);

  return client;
}

/** The service decides how the Orchestrator proves who it is, whatever was asked for. */
function readClient(data: Data, { authMethods }: SignInService): OAuthClient | null {
  const [id = '', secret = ''] = [readText(data.client_id), readText(data.client_secret)];
  const chosen = readText(data.token_endpoint_auth_method);
  if (id === '') return null;
  if (secret === '' || chosen === 'none') return { id, secret: null, method: 'none' };

  return { id, secret, method: chosen === BASIC || chosen === POST ? chosen : secretMethod(secret, authMethods) };
}

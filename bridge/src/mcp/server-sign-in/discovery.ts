import { readBoolean, readList, readText, requiredText } from '../../../../core/src/shared/field-readers.ts';
import type { Data } from '../../../../core/src/shared/field-readers.ts';
import { McpServerError } from '../server-connections/mcp-server-error.ts';
import { joinScopes } from './challenge.ts';
import { SIGN_IN_ERROR } from './server-sign-in-constants.ts';
import { firstDescription, safeAddress } from './sign-in-http.ts';
import type { SignInChallenge, SignInService, SignInTarget } from './types.ts';

const RESOURCE_DOCUMENT = 'oauth-protected-resource';
const SERVICE_DOCUMENT = { oauth: 'oauth-authorization-server', openId: 'openid-configuration' } as const;
const CODE_CHALLENGE_METHOD = 'S256';
const OFFLINE_SCOPE = 'offline_access';
const LAST_SLASH = /\/$/u;

function pathOf(url: URL): string {
  return url.pathname.replace(LAST_SLASH, '');
}

function wellKnown(url: URL, document: string, path = pathOf(url)): string {
  return `${url.origin}/.well-known/${document}${path}`;
}

function texts(value: unknown): string[] {
  return readList(value).filter((item) => typeof item === 'string');
}

/** The order of MCP 2026-07-28: OAuth first, then OpenID, with the path of the service in both places. */
function serviceDocuments(issuer: URL): string[] {
  const appended = `${issuer.origin}${pathOf(issuer)}/.well-known/${SERVICE_DOCUMENT.openId}`;
  return [
    ...new Set([wellKnown(issuer, SERVICE_DOCUMENT.oauth), wellKnown(issuer, SERVICE_DOCUMENT.openId), appended]),
  ];
}

/** A description made for another address could get us tokens that are not ours to use. */
function requireOwnResource(resource: string | undefined, serverUrl: string): string {
  const [url, server] = [
    resource !== undefined && URL.canParse(resource) ? new URL(resource) : null,
    new URL(serverUrl),
  ];
  const isOwn = url?.origin === server.origin && `${pathOf(server)}/`.startsWith(`${pathOf(url)}/`);
  if (!isOwn || resource === undefined) throw new McpServerError(SIGN_IN_ERROR.foreign);

  return resource;
}

function readService(data: Data, issuer: string, serverUrl: string): SignInService {
  const text = requiredText(data, ['issuer', 'authorization_endpoint', 'token_endpoint']);
  // A service may only speak for itself.
  if (text?.issuer !== issuer) throw new McpServerError(SIGN_IN_ERROR.foreign);

  if (!texts(data.code_challenge_methods_supported).includes(CODE_CHALLENGE_METHOD)) {
    throw new McpServerError(SIGN_IN_ERROR.noPkce);
  }

  const registration = readText(data.registration_endpoint);
  return {
    issuer,
    authorizationEndpoint: safeAddress(text.authorization_endpoint, serverUrl),
    tokenEndpoint: safeAddress(text.token_endpoint, serverUrl),
    registrationEndpoint: registration === undefined ? null : safeAddress(registration, serverUrl),
    namesItself: readBoolean(data.authorization_response_iss_parameter_supported) === true,
    scopes: texts(data.scopes_supported),
    authMethods: texts(data.token_endpoint_auth_methods_supported),
  };
}

/** Whether the user can sign in with only a browser: without a token, or an app of their own at the service. */
export async function offersBrowserSignIn(serverUrl: string, challenge: SignInChallenge): Promise<boolean> {
  try {
    const { service } = await discoverSignIn(serverUrl, challenge);
    return service.registrationEndpoint !== null;
  } catch {
    return false;
  }
}

/** Finds out who signs users in for a server. Everything read here comes from outside and is checked. */
export async function discoverSignIn(serverUrl: string, challenge: SignInChallenge): Promise<SignInTarget> {
  const server = new URL(serverUrl);
  const metadata = await firstDescription(
    challenge.metadataUrl === null
      ? [...new Set([wellKnown(server, RESOURCE_DOCUMENT), wellKnown(server, RESOURCE_DOCUMENT, '')])]
      : [safeAddress(challenge.metadataUrl, serverUrl)],
  );
  // Servers from before 2025-06-18 have no such description and sign users in themselves.
  const issuer = metadata ? texts(metadata.authorization_servers)[0] : server.origin;
  if (issuer === undefined) throw new McpServerError(SIGN_IN_ERROR.notOffered);

  const description = await firstDescription(serviceDocuments(new URL(safeAddress(issuer, serverUrl))));
  if (!description) throw new McpServerError(SIGN_IN_ERROR.notOffered);

  const service = readService(description, issuer, serverUrl);
  const wanted = challenge.scope ?? joinScopes(...texts(metadata?.scopes_supported));
  return {
    serverUrl,
    service,
    resource: metadata
      ? requireOwnResource(readText(metadata.resource), serverUrl)
      : `${server.origin}${pathOf(server)}`,
    scope: service.scopes.includes(OFFLINE_SCOPE) ? joinScopes(wanted, OFFLINE_SCOPE) : wanted,
  };
}

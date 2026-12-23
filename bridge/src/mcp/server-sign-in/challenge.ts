import type { SignInChallenge } from './types.ts';

const BEARER = /\bbearer\b/iu;
const PARAMETER = /([a-z_]+)\s*=\s*(?:"([^"]*)"|([^\s,"]+))/giu;
const MISSING_SCOPE = 'insufficient_scope';

export const NO_CHALLENGE: SignInChallenge = { metadataUrl: null, scope: null, isScopeMissing: false };

/** Reads a `WWW-Authenticate` header. The server writes it, so each part is checked again where it is used. */
export function readChallenge(header: string | null): SignInChallenge {
  if (header === null || !BEARER.test(header)) return NO_CHALLENGE;

  const parameters = new Map<string, string>();

  for (const [, name = '', quoted, plain] of header.matchAll(PARAMETER)) {
    const value = quoted ?? plain ?? '';
    if (value !== '') parameters.set(name.toLowerCase(), value);
  }

  return {
    metadataUrl: parameters.get('resource_metadata') ?? null,
    scope: parameters.get('scope') ?? null,
    isScopeMissing: parameters.get('error') === MISSING_SCOPE,
  };
}

/** The permissions of both, so that asking for one more doesn't lose the others. */
export function joinScopes(...scopes: readonly (string | null)[]): string | null {
  const names = scopes.flatMap((scope) => scope?.split(' ') ?? []).filter((name) => name !== '');
  return names.length === 0 ? null : [...new Set(names)].join(' ');
}

import type { NewMcpServer } from '../../../../core/src/contracts/mcp-servers.ts';
import { isWithinDomain, KNOWN_SERVICES, serviceAt, TOKEN_KINDS } from './known-services.ts';
import type { KnownService, TokenKind } from './known-services.ts';
import { MCP_FIELD, MCP_INPUT_PROBLEM } from './mcp-picker-constants.ts';

export type InputProblem = {
  text: string;
  /** The same server with the mistake put right. */
  fixed?: NewMcpServer;
  /** The check may be wrong, so the user can go on. */
  canIgnore?: boolean;
};

type InputCheck = (server: NewMcpServer) => InputProblem | null;

const SCHEME = /^[a-z][a-z\d+.-]*:\/\//iu;
const LOCAL_HOST = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])(?=[:/]|$)/iu;
const BEARER_WORD = /^(?:authorization:\s*)?bearer\s+/iu;
/** The start of a server, and the older kind of connection that the Orchestrator doesn't speak. */
const NOT_MCP_PATHS: readonly string[] = ['/', '/sse'];
/** The fields where a token would be shown, saved in the open or sent as something else. */
const FIELDS_WITHOUT_TOKENS = ['name', 'url', 'clientId', 'clientSecret'] as const;

/** Instructions often show the whole header, "Bearer abc". */
export function bareToken(text: string): string {
  return text.trim().replace(BEARER_WORD, '');
}

function tokenKind(text = ''): TokenKind | undefined {
  return TOKEN_KINDS.find(({ prefix }) => prefix.test(text));
}

function withoutCredentials({ name, url }: NewMcpServer): NewMcpServer {
  return { name, url };
}

function withScheme(address: string): string {
  if (SCHEME.test(address)) return address;

  return `${LOCAL_HOST.test(address) ? 'http' : 'https'}://${address}`;
}

const checkMisplacedText: InputCheck = (server) => {
  for (const field of FIELDS_WITHOUT_TOKENS) {
    const kind = tokenKind(server[field]);
    if (kind) return { text: MCP_INPUT_PROBLEM.tokenElsewhere(kind.owner, MCP_FIELD[field].label) };
  }

  return SCHEME.test(server.token ?? '') ? { text: MCP_INPUT_PROBLEM.addressAsToken } : null;
};

/** A website or a normal API in place of the MCP server, or an address without its start. */
const checkAddress: InputCheck = (server) => {
  const address = withScheme(server.url);
  if (!URL.canParse(address)) return null;

  const { host, pathname } = new URL(address);
  const service = serviceAt(address);
  const isServer = service !== undefined && !NOT_MCP_PATHS.includes(pathname);
  const meant = service ?? KNOWN_SERVICES.find(({ sites }) => isWithinDomain(host, sites));

  if (meant && !isServer) {
    const { name, url } = meant;
    return { text: MCP_INPUT_PROBLEM.otherAddress(name, url), fixed: { ...server, url }, canIgnore: true };
  }

  if (address === server.url) return null;

  return { text: MCP_INPUT_PROBLEM.noScheme(address), fixed: { ...server, url: address } };
};

/** Runs before anything is sent, so one service's token doesn't reach another. */
const checkTokenOwner: InputCheck = (server) => {
  const kind = tokenKind(server.token);
  if (!kind || !URL.canParse(server.url)) return null;

  const { host, hostname } = new URL(server.url);
  if (LOCAL_HOST.test(hostname)) return null;

  if (!isWithinDomain(hostname, kind.domains)) {
    return { text: MCP_INPUT_PROBLEM.otherOwner(kind.owner, host), canIgnore: true };
  }

  if (kind.isForOtherApi !== true) return null;

  return { text: MCP_INPUT_PROBLEM.otherApi(kind.owner), fixed: withoutCredentials(server), canIgnore: true };
};

/** A GitHub app or token must come from the user. */
function checkMissing({ name }: KnownService, hasCredentials: boolean): InputProblem | null {
  return hasCredentials ? null : { text: MCP_INPUT_PROBLEM.needsToken(name) };
}

/** What a known service needs, and what it doesn't. */
const checkCredentials: InputCheck = (server) => {
  const service = serviceAt(server.url);
  if (!service) return null;

  const { name, access } = service;
  const hasToken = Boolean(server.token);
  const hasClient = [server.clientId, server.clientSecret].some(Boolean);
  if (access === 'token') return checkMissing(service, hasToken || hasClient);

  const surplus = { fixed: withoutCredentials(server), canIgnore: true };
  if (access === 'open') return hasToken || hasClient ? { text: MCP_INPUT_PROBLEM.isOpen(name), ...surplus } : null;

  return hasClient && !hasToken ? { text: MCP_INPUT_PROBLEM.noClientNeeded(name), ...surplus } : null;
};

const CHECKS: readonly InputCheck[] = [checkMisplacedText, checkAddress, checkTokenOwner, checkCredentials];

/** The first likely mistake in what the user typed. Its text never repeats a token. */
export function findInputProblem(server: NewMcpServer): InputProblem | null {
  for (const check of CHECKS) {
    const problem = check(server);
    if (problem) return problem;
  }

  return null;
}

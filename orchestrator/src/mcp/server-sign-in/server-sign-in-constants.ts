import { MCP_SIGN_IN_ADDRESS } from '../../../../core/src/contracts/mcp-servers.ts';
import { toMilliseconds } from '../../../../core/src/shared/units.ts';

export const SIGN_IN_LIMIT = {
  requestTimeoutMs: 20_000,
  /** How long the browser page may stay open. */
  waitMs: toMilliseconds({ minutes: 10 }),
  /** A token is renewed this long before it ends, so a call doesn't fail on the way. */
  renewEarlyMs: toMilliseconds({ minutes: 1 }),
  tokenChars: 16_000,
} as const;

/** Never the service's own words: they can hold anything, and the user reads these as the Orchestrator's. */
export const SIGN_IN_ERROR = {
  notOffered: 'The server refused access and offers no sign-in, so it needs a token. Paste one and try again.',
  address: 'The sign-in address of this server is not safe to use: it must start with https://.',
  foreign: 'The server describes a sign-in for another address, so it was not used.',
  noPkce: 'The sign-in of this server lacks a protection that MCP requires (PKCE), so it was not used.',
  needsClient: `This service doesn't let new apps register themselves. Register one there with the address ${MCP_SIGN_IN_ADDRESS}, then add its client ID under "More". Or paste a token.`,
  registration: 'The service did not accept Logseq AI as an app. Register one there yourself and add its client ID.',
  otherService: 'The server now uses another sign-in service. Remove it and add it again.',
  declined: 'The sign-in was cancelled in the browser, or the service refused it.',
  mixUp: 'The answer came from another sign-in service than the one that was opened, so it was not used.',
  exchange: 'The service did not finish the sign-in. Try again.',
  unreachable: 'The sign-in service did not answer. Try again later.',
  timeout: 'The sign-in took too long. Try again.',
  cancelled: 'The sign-in was cancelled.',
  expired: 'The sign-in has ended. Sign in again from the + menu of a chat.',
  noRoom: 'This computer did not let the Orchestrator wait for the browser. Try again.',
} as const;

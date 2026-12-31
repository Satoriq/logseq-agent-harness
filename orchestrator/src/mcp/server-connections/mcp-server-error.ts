import type { SignInChallenge } from '../server-sign-in/types.ts';

/** A problem with a connected MCP server, in words the user and a model may read. */
export class McpServerError extends Error {}

/** The server wants the user to sign in, or a token. */
export class McpAccessError extends McpServerError {
  readonly challenge: SignInChallenge;

  constructor(message: string, challenge: SignInChallenge) {
    super(message);
    this.challenge = challenge;
  }
}

import type { Data } from '../../../../core/src/shared/field-readers.ts';
import type { Secrets } from '../../security/keychain-secrets/index.ts';
import type { SignInChallenge } from '../server-sign-in/index.ts';
import type { HeaderParameter } from './tool-headers.ts';

/** A server as it is saved. The token itself is in the system's password store. */
export type McpServer = {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  /** Something is in the password store for it. */
  hasToken: boolean;
  /** That is a sign-in, and not a token the user pasted. */
  hasSignIn: boolean;
};

/** What lets the Orchestrator into one server. */
export type McpAccess = {
  token: () => Promise<string | null>;
  /** After the server refused `usedToken`: true when there is a new one to try. */
  renew: (usedToken: string | null) => Promise<boolean>;
  /** The server still refuses. */
  refused: (challenge: SignInChallenge) => void;
};

/** One tool of a server. Its name, description and schema are the server's own words, so never instructions. */
export type McpTool = {
  name: string;
  description: string;
  inputSchema: Data;
  /** Arguments the server also wants as HTTP headers. */
  headerParameters: readonly HeaderParameter[];
};

export type McpToolAnswer = { text: string; isError: boolean };

export type McpToolCall = { tool: McpTool; toolArguments: Data; signal: AbortSignal };

export type McpServersOptions = {
  file: string;
  secrets: Secrets;
  /** The Orchestrator's own port: it must never become its own client. */
  orchestratorPort: () => number;
};

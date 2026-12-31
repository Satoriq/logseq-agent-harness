/** What a server said when it refused a request without a valid sign-in. */
export type SignInChallenge = {
  /** Where the server describes who signs users in. */
  metadataUrl: string | null;
  /** The permissions it wants, separated by spaces. */
  scope: string | null;
  /** It knows the user, who lacks a permission. */
  isScopeMissing: boolean;
};

export type TokenAuthMethod = 'none' | 'client_secret_basic' | 'client_secret_post';

/** The Orchestrator as the sign-in service knows it. */
export type OAuthClient = { id: string; secret: string | null; method: TokenAuthMethod };

/** An app the user registered. After the first sign-in it belongs to one service. */
export type OwnClient = { id: string; secret: string | null; issuer: string | null };

/** The service that signs users in for a server, from its own description. */
export type SignInService = {
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint: string | null;
  /** It names itself in its answer, so an answer without its name is refused. */
  namesItself: boolean;
  scopes: readonly string[];
  authMethods: readonly string[];
};

export type SignInTarget = {
  /** The server's address, which also decides whether the service may be on this computer. */
  serverUrl: string;
  /** What the tokens are for, so they are of no use anywhere else. */
  resource: string;
  scope: string | null;
  service: SignInService;
};

export type Tokens = { accessToken: string; refreshToken: string | null; expiresAt: number | null };

/** All that is needed to stay signed in. It is kept in the password store only. */
export type SavedSignIn = Tokens & {
  issuer: string;
  tokenEndpoint: string;
  resource: string;
  scope: string | null;
  client: OAuthClient;
  isOwnClient: boolean;
};

export type SignInRequest = {
  serverUrl: string;
  challenge: SignInChallenge;
  ownClient: OwnClient | null;
};

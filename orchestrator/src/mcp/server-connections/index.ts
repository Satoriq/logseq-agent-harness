import { randomUUID } from 'node:crypto';
import type { McpServerStatus, McpSignIn, NewMcpServer } from '../../../../core/src/contracts/mcp-servers.ts';
import { joinScopes, offersBrowserSignIn, PendingSignIn, SignedInSession } from '../server-sign-in/index.ts';
import type { SavedSignIn, SignInChallenge, SignInState } from '../server-sign-in/index.ts';
import { McpRemote } from './mcp-remote.ts';
import { McpAccessError, McpServerError } from './mcp-server-error.ts';
import { checkNewServer, requireRoomFor } from './new-server.ts';
import type { CheckedServer } from './new-server.ts';
import { fixedAccess, ServerAccess, sessionAccess } from './server-access.ts';
import { MCP_LIMIT, MCP_SERVER_ERROR } from './server-connections-constants.ts';
import { McpServerStore } from './server-store.ts';
import { argumentHeaders } from './tool-headers.ts';
import { fetchTools } from './tool-list.ts';
import { readToolAnswer } from './tool-result-text.ts';
import type { McpServer, McpServersOptions, McpTool, McpToolAnswer, McpToolCall } from './types.ts';

export { McpServerError } from './mcp-server-error.ts';
export { isSameServerName } from './new-server.ts';
export type { McpServer, McpTool, McpToolAnswer } from './types.ts';

type Connection = { remote: McpRemote; tools: McpTool[]; checkedAt: number };
/** What a new server is let in with. Neither means that it is open to everyone. */
type Credential = { token?: string | null; signIn?: SavedSignIn };

/**
 * MCP servers the user connected, the other direction of `client-connections/`. This only talks to them:
 * whether something may be sent is decided on a card first (tools/mcp-server-tools). Programs started over
 * stdio are left out, because saving one from the panel would let the panel's token run any command.
 */
export class McpServers {
  readonly #options: McpServersOptions;
  readonly #store: McpServerStore;
  readonly #access: ServerAccess;
  readonly #pending = new PendingSignIn();
  readonly #connections = new Map<string, Connection>();

  constructor(options: McpServersOptions) {
    this.#options = options;
    this.#store = new McpServerStore(options.file);
    this.#access = new ServerAccess(options.secrets);
  }

  async list(): Promise<McpServerStatus[]> {
    return Promise.all(
      (await this.#store.read()).map(async (server) => {
        const tools = this.#connections.get(server.id)?.tools.map(({ name }) => name);
        return { ...server, ...(tools ? { tools } : {}), ...(await this.#access.status(server)) };
      }),
    );
  }

  async enabled(): Promise<McpServer[]> {
    return (await this.#store.read()).filter((server) => server.enabled);
  }

  /**
   * Asks the server for its tools first, so nothing is saved for an address or token that doesn't work. A
   * server that wants a sign-in is saved when the user comes back from the page that this returns.
   */
  async add(server: NewMcpServer): Promise<McpSignIn | null> {
    const checked = checkNewServer(server, this.#options.orchestratorPort());
    requireRoomFor(checked.name, await this.#store.read());
    const { url, token, ownClient } = checked;

    try {
      const connection = await this.#connect(new McpRemote({ url, access: fixedAccess(token) }));
      await this.#saveNew(checked, connection, { token });
      return null;
    } catch (error) {
      if (!(error instanceof McpAccessError)) throw error;

      if (token !== null) {
        const canSignIn = await offersBrowserSignIn(url, error.challenge);
        throw canSignIn ? new McpServerError(MCP_SERVER_ERROR.tokenNotNeeded) : error;
      }

      return this.#pending.start({ serverUrl: url, challenge: error.challenge, ownClient }, async (signIn) => {
        const session = new SignedInSession(signIn, () => Promise.resolve());
        const connection = await this.#connect(new McpRemote({ url, access: sessionAccess(session) }));
        await this.#saveNew(checked, connection, { signIn: session.current });
      });
    }
  }

  /** Signs in again at a server that is connected already, with every permission it asked for so far. */
  async signIn(id: string): Promise<McpSignIn> {
    const server = await this.#require(id);
    const challenge = await this.#challengeOf(server);
    // Reads the saved sign-in, if it still can be read.
    await this.#access.of(server).catch(() => undefined);
    const session = this.#access.sessionOf(id);
    const request = {
      serverUrl: server.url,
      challenge: { ...challenge, scope: joinScopes(session?.wantedScope ?? null, challenge.scope) },
      ownClient: session?.ownClient ?? null,
    };
    return this.#pending.start(request, async (signIn) => {
      await this.#require(id);
      await this.#access.saveSignIn(id, signIn);
      await this.#store.change((servers) =>
        servers.map((other) => (other.id === id ? { ...other, hasToken: true, hasSignIn: true } : other)),
      );
      await this.check(id);
    });
  }

  signInProgress(id: string): SignInState | null {
    return this.#pending.progress(id);
  }

  cancelSignIn(id: string): void {
    this.#pending.cancel(id);
  }

  async setEnabled(id: string, enabled: boolean): Promise<void> {
    await this.#require(id);
    await this.#store.change((servers) =>
      servers.map((server) => (server.id === id ? { ...server, enabled } : server)),
    );
    if (!enabled) this.#connections.delete(id);
  }

  async remove(id: string): Promise<void> {
    const server = await this.#require(id);
    await this.#store.change((servers) => servers.filter((candidate) => candidate.id !== id));
    this.#connections.delete(id);
    if (server.hasToken) await this.#access.remove(id);
  }

  /** Asks the server again now, whatever is remembered. */
  async check(id: string): Promise<void> {
    const server = await this.#require(id);
    this.#connections.delete(id);
    await this.tools(server);
  }

  async tools(server: McpServer): Promise<McpTool[]> {
    return (await this.#connectionOf(server)).tools;
  }

  /** Sends one call. The caller has shown it to the user. */
  async call(server: McpServer, { tool, toolArguments, signal }: McpToolCall): Promise<McpToolAnswer> {
    const { remote } = await this.#connectionOf(server);
    const result = await remote.request({
      method: 'tools/call',
      params: { name: tool.name, arguments: toolArguments },
      headers: argumentHeaders(tool.headerParameters, toolArguments),
      signal: AbortSignal.any([signal, AbortSignal.timeout(MCP_LIMIT.callTimeoutMs)]),
    });
    return readToolAnswer(result);
  }

  async #require(id: string): Promise<McpServer> {
    const server = (await this.#store.read()).find((candidate) => candidate.id === id);
    if (!server) throw new McpServerError(MCP_SERVER_ERROR.unknown);

    return server;
  }

  /** What the server says to a stranger: where to sign in, and for which permissions. */
  async #challengeOf({ url }: McpServer): Promise<SignInChallenge> {
    try {
      await this.#connect(new McpRemote({ url, access: fixedAccess(null) }));
    } catch (error) {
      if (error instanceof McpAccessError) return error.challenge;

      throw error;
    }

    throw new McpServerError(MCP_SERVER_ERROR.signedInAlready);
  }

  async #saveNew({ name, url }: CheckedServer, connection: Connection, credential: Credential): Promise<void> {
    const { token = null, signIn } = credential;
    const id = randomUUID();
    const hasSignIn = signIn !== undefined;
    const hasToken = hasSignIn || token !== null;
    if (signIn) await this.#access.saveSignIn(id, signIn);
    else if (token !== null) await this.#access.saveToken(id, token);

    try {
      await this.#store.change((servers) => {
        requireRoomFor(name, servers);
        return [...servers, { id, name, url, enabled: true, hasToken, hasSignIn }];
      });
    } catch (error) {
      if (hasToken) await this.#access.remove(id);

      throw error;
    }

    // A signed-in connection is opened again: this one can't renew its tokens.
    if (!hasSignIn) this.#connections.set(id, connection);
  }

  async #connectionOf(server: McpServer): Promise<Connection> {
    const known = this.#connections.get(server.id);
    if (known && Date.now() - known.checkedAt < MCP_LIMIT.toolsKeptMs) return known;

    const remote = known?.remote ?? new McpRemote({ url: server.url, access: await this.#access.of(server) });
    const connection = await this.#connect(remote);
    this.#connections.set(server.id, connection);
    return connection;
  }

  async #connect(remote: McpRemote): Promise<Connection> {
    const tools = await fetchTools(remote, AbortSignal.timeout(MCP_LIMIT.listTimeoutMs));
    return { remote, tools, checkedAt: Date.now() };
  }
}

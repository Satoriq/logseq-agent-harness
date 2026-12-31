import type {
  McpServerAction,
  McpServersReply,
  McpServerStatus,
  McpSignInProgress,
  NewMcpServer,
} from '../../../../core/src/contracts/mcp-servers.ts';
import type { OrchestratorRequest } from './types';

/** The Orchestrator asks the server, and for a sign-in a few addresses more, before it answers. */
const CONNECT_TIMEOUT_MS = 120_000;

type Request = <T>(request: OrchestratorRequest) => Promise<T>;

/** The Orchestrator's routes for the MCP servers whose tools chats use. */
export class McpServerClient {
  readonly #request: Request;

  constructor(request: Request) {
    this.#request = request;
  }

  async list(): Promise<McpServerStatus[]> {
    return (await this.#request<McpServersReply>({ method: 'GET', path: '/v1/mcp-servers' })).servers;
  }

  /** The Orchestrator connects first and saves the server only when it answers. */
  add(server: NewMcpServer): Promise<McpServersReply> {
    return this.#request({ method: 'POST', path: '/v1/mcp-servers', body: server, timeoutMs: CONNECT_TIMEOUT_MS });
  }

  change(id: string, action: McpServerAction): Promise<McpServersReply> {
    const path = `/v1/mcp-servers/${encodeURIComponent(id)}`;
    return this.#request({ method: 'POST', path, body: { action }, timeoutMs: CONNECT_TIMEOUT_MS });
  }

  signInProgress(id: string): Promise<McpSignInProgress> {
    return this.#request({ method: 'GET', path: `/v1/mcp-sign-ins/${encodeURIComponent(id)}` });
  }

  async cancelSignIn(id: string): Promise<void> {
    await this.#request({ method: 'POST', path: `/v1/mcp-sign-ins/${encodeURIComponent(id)}`, body: {} });
  }
}

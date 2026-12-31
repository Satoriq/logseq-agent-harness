import { CHATGPT_APP } from '../../../../core/src/contracts/connected-apps.ts';
import type {
  ConnectedAppId,
  ConnectedAppRequest,
  ConnectedAppsReply,
} from '../../../../core/src/contracts/connected-apps.ts';
import { INSTALL_TIMEOUT_MS } from './orchestrator-client-constants.ts';
import type { OrchestratorRequest } from './types';

type Request = <T>(request: OrchestratorRequest) => Promise<T>;

/** The Orchestrator's routes for the apps that use the notes through it. */
export class ConnectedAppClient {
  readonly #request: Request;

  constructor(request: Request) {
    this.#request = request;
  }

  list(): Promise<ConnectedAppsReply> {
    return this.#request({ method: 'GET', path: '/v1/connected-apps' });
  }

  change(id: ConnectedAppId, change: ConnectedAppRequest): Promise<ConnectedAppsReply> {
    // Connecting ChatGPT can download OpenAI's tunnel program first.
    const canDownload = id === CHATGPT_APP && change.action === 'connect';
    const timeout = canDownload ? { timeoutMs: INSTALL_TIMEOUT_MS } : {};
    return this.#request({ method: 'POST', path: `/v1/connected-apps/${id}`, body: change, ...timeout });
  }
}

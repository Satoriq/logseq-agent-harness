import type { PanelError } from '../../../../core/src/contracts/panel-errors.ts';
import type { OrchestratorRequest } from './types';

/** An own timeout also keeps these requests from being tried again, which would record a new error. */
const ERROR_LOG_TIMEOUT_MS = 6_000;

type Request = <T>(request: OrchestratorRequest) => Promise<T>;

/** The Orchestrator's Errors.md. */
export class ErrorLogClient {
  readonly #request: Request;

  constructor(request: Request) {
    this.#request = request;
  }

  async read(): Promise<string> {
    const reply = await this.#request<{ log?: unknown }>({
      method: 'GET',
      path: '/v1/error-log',
      timeoutMs: ERROR_LOG_TIMEOUT_MS,
    });
    return typeof reply.log === 'string' ? reply.log : '';
  }

  add(errors: readonly PanelError[]): Promise<unknown> {
    return this.#request({
      method: 'POST',
      path: '/v1/error-log',
      body: { errors },
      timeoutMs: ERROR_LOG_TIMEOUT_MS,
    });
  }
}

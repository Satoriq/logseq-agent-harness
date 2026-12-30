import type { PanelError } from '../../../../core/src/contracts/panel-errors.ts';
import type { BridgeRequest } from './types';

/** An own timeout also keeps these requests from being tried again, which would record a new error. */
const ERROR_LOG_TIMEOUT_MS = 6_000;

type Request = <T>(request: BridgeRequest) => Promise<T>;

/** The Bridge's Errors.md. */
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

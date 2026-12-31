import type { PinAction, PinnedAnswer } from '../../../../core/src/contracts/pinned-answers.ts';
import type { OrchestratorRequest } from './types';

/** Reads every source of every pinned answer. */
const LIST_TIMEOUT_MS = 60_000;

type Request = <T>(request: OrchestratorRequest) => Promise<T>;
type Pins = { pins: PinnedAnswer[] };

/** The Orchestrator's routes for pinned answers. Every change answers with the whole list. */
export class PinClient {
  readonly #request: Request;

  constructor(request: Request) {
    this.#request = request;
  }

  async #pins(method: string, path: string, body?: unknown): Promise<PinnedAnswer[]> {
    return (await this.#request<Pins>({ method, path, body, timeoutMs: LIST_TIMEOUT_MS })).pins;
  }

  list(): Promise<PinnedAnswer[]> {
    return this.#pins('GET', '/v1/pins');
  }

  add(chatId: string, messageId: string): Promise<PinnedAnswer[]> {
    return this.#pins('POST', '/v1/pins', { chatId, messageId });
  }

  act(id: string, action: PinAction): Promise<PinnedAnswer[]> {
    return this.#pins('POST', `/v1/pins/${encodeURIComponent(id)}`, { action });
  }
}

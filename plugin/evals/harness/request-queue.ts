import { HARNESS_ERROR, SIDE_TEXT } from './harness-constants.ts';
import type { ModelRequest } from './model-request.ts';

/** What the scripted model says: words, or a call of a tool. */
export type ModelBlock =
  { type: 'text'; text: string } | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> };

export type ModelFailure = { status: number; type: string; message: string };

/** A request that waits for its answer. */
export type OpenRequest = {
  request: ModelRequest;
  answer: (blocks: readonly ModelBlock[]) => void;
  /** Answers with an error, as the real servers sometimes do. */
  refuse: (failure: ModelFailure) => void;
};

/** Which request a reader waits for, and when it gives up. */
export type RequestFilter = { isWanted?: (request: ModelRequest) => boolean; signal?: AbortSignal };

/** Where the requests of the chats come in. */
export type RequestSource = { nextRequest: (filter?: RequestFilter) => Promise<OpenRequest> };

type Reader = { isWanted: (request: ModelRequest) => boolean; take: (open: OpenRequest) => void };

/** Brings each request to the check that waits for it. Those that nobody waits for yet are kept. */
export class RequestQueue implements RequestSource {
  #sideText: string = SIDE_TEXT;
  readonly #waiting: OpenRequest[] = [];
  readonly #readers: Reader[] = [];

  /** Whether nobody has asked the model anything that no check has seen. */
  get isEmpty(): boolean {
    return this.#waiting.length === 0;
  }

  /** What the model says from now on to a request without tools. No check waits for one of those. */
  sayAside(text: string): void {
    this.#sideText = text;
  }

  hand(open: OpenRequest): void {
    if (open.request.tools.length === 0) {
      open.answer([{ type: 'text', text: this.#sideText }]);
      return;
    }

    const index = this.#readers.findIndex(({ isWanted }) => isWanted(open.request));
    const [reader] = index === -1 ? [] : this.#readers.splice(index, 1);
    if (reader) reader.take(open);
    else this.#waiting.push(open);
  }

  nextRequest({ isWanted = () => true, signal }: RequestFilter = {}): Promise<OpenRequest> {
    const index = this.#waiting.findIndex(({ request }) => isWanted(request));
    const [waiting] = index === -1 ? [] : this.#waiting.splice(index, 1);
    if (waiting) return Promise.resolve(waiting);

    const { promise, resolve, reject } = Promise.withResolvers<OpenRequest>();
    const reader = { isWanted, take: resolve };
    this.#readers.push(reader);

    const giveUp = (): void => {
      const place = this.#readers.indexOf(reader);
      if (place !== -1) this.#readers.splice(place, 1);

      reject(new Error(HARNESS_ERROR.endedEarly));
    };

    signal?.addEventListener('abort', giveUp, { once: true });
    return promise;
  }
}

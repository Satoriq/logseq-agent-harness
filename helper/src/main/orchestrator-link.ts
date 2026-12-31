import { HELPER_PATHS, isHelperEvent } from '../../../core/src/contracts/helper-app.ts';
import type { HelperEvent, HelperLocation, HelperReport } from '../../../core/src/contracts/helper-app.ts';
import { readToken } from './helper-files.ts';
import { ORCHESTRATOR_LINK } from './helper-main-constants.ts';

const FRAME_END = '\n\n';
const DATA_LINE = 'data: ';
const UNAUTHORIZED = 401;

export type OrchestratorLinkOptions = {
  location: HelperLocation;
  onEvent: (event: HelperEvent) => void;
  /** Connected (with this token) or not. */
  onConnection: (connected: boolean, token: string | null) => void;
};

function eventsFrom(frame: string): HelperEvent | null {
  const data = frame
    .split('\n')
    .filter((line) => line.startsWith(DATA_LINE))
    .map((line) => line.slice(DATA_LINE.length))
    .join('\n');
  if (!data) return null;

  try {
    const event: unknown = JSON.parse(data);
    return isHelperEvent(event) ? event : null;
  } catch {
    return null;
  }
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/**
 * The helper's line to the Orchestrator: one event stream, kept open while the app runs. The Orchestrator sees the app as
 * running while it is open, and sends toggles, settings and quit over it. Lost, it is opened again, with the
 * token read anew from its file.
 */
export class OrchestratorLink {
  readonly #options: OrchestratorLinkOptions;
  readonly #stop = new AbortController();
  #token: string | null = null;
  #connected = false;

  constructor(options: OrchestratorLinkOptions) {
    this.#options = options;
  }

  get connected(): boolean {
    return this.#connected;
  }

  start(): void {
    void this.#run();
  }

  stop(): void {
    this.#stop.abort();
  }

  /** Tells the Orchestrator about the shortcut, or that the user quit. Best effort. */
  async report(report: HelperReport): Promise<void> {
    if (!this.#token) return;

    await fetch(`${this.#options.location.orchestratorUrl}${HELPER_PATHS.state}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.#token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(report),
      signal: AbortSignal.timeout(ORCHESTRATOR_LINK.reportTimeoutMs),
    }).catch(() => undefined);
  }

  async #run(): Promise<void> {
    let wait: number = ORCHESTRATOR_LINK.retryMs;

    while (!this.#stop.signal.aborted) {
      const wasConnected = await this.#follow().catch(() => false);
      this.#setConnected(false);
      // A stream that worked retries soon; an Orchestrator that is down is asked less and less often.
      wait = wasConnected ? ORCHESTRATOR_LINK.retryMs : Math.min(wait * 2, ORCHESTRATOR_LINK.maxRetryMs);
      await delay(wait, this.#stop.signal);
    }
  }

  /** Follows the stream until it ends; true when it was open at all. */
  async #follow(): Promise<boolean> {
    this.#token = await readToken(this.#options.location);
    if (!this.#token) return false;

    const response = await fetch(`${this.#options.location.orchestratorUrl}${HELPER_PATHS.events}`, {
      headers: { Authorization: `Bearer ${this.#token}`, Accept: 'text/event-stream' },
      signal: this.#stop.signal,
    });
    if (response.status === UNAUTHORIZED || !response.ok || !response.body) return false;

    this.#setConnected(true);
    await this.#read(response.body);
    return true;
  }

  async #read(body: ReadableStream<Uint8Array>): Promise<void> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      buffer += decoder.decode(chunk.value, { stream: true });
      buffer = this.#dispatchFrames(buffer);
    }
  }

  /** Hands every complete frame on and returns what is left of the next one. */
  #dispatchFrames(buffer: string): string {
    let rest = buffer;

    for (let end = rest.indexOf(FRAME_END); end !== -1; end = rest.indexOf(FRAME_END)) {
      const event = eventsFrom(rest.slice(0, end));
      rest = rest.slice(end + FRAME_END.length);
      if (event) this.#options.onEvent(event);
    }

    return rest;
  }

  #setConnected(connected: boolean): void {
    if (this.#connected === connected) return;

    this.#connected = connected;
    this.#options.onConnection(connected, this.#token);
  }
}

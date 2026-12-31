import {
  MAX_PANEL_ERRORS,
  errorLogLine,
  panelErrorSummary,
  readPanelError,
} from '../../../../core/src/contracts/panel-errors.ts';
import type { PanelError } from '../../../../core/src/contracts/panel-errors.ts';
import { errorReason, exceptionName } from '../../../../core/src/observability/error-reasons.ts';
import { toMilliseconds } from '../../../../core/src/shared/units.ts';
import { PANEL_VERSION } from '../../metadata/panel-version.ts';

/** The Orchestrator's error log. Null while no Orchestrator is set up. */
export type ErrorLogPort = {
  add: (errors: readonly PanelError[]) => Promise<unknown>;
  read: () => Promise<string>;
};

/** `message` and `error` are only sorted into fixed words here. Neither is kept or sent. */
export type ErrorDetails = Pick<PanelError, 'source'> &
  Partial<Pick<PanelError, 'level' | 'label' | 'code' | 'provider' | 'status'>> & {
    message?: string | undefined;
    error?: unknown;
  };

export type ErrorLogView = { log: string; hasOrchestratorLog: boolean };

/** A connection that keeps failing is one entry a minute, not one per attempt. */
const REPEAT_MS = toMilliseconds({ minutes: 1 });
const FRAME = /\bindex\.js:\d+:\d+(?=\)?$)/gm;

function toPanelError({ message, error, ...details }: ErrorDetails): PanelError | null {
  const isError = error instanceof Error;
  return readPanelError({
    level: 'ERROR',
    ...details,
    at: Date.now(),
    panel: PANEL_VERSION,
    reason: errorReason(message ?? (isError ? error.message : undefined)),
    exception: isError ? exceptionName(error) : undefined,
    frames: isError ? (error.stack?.match(FRAME) ?? []) : [],
  });
}

/** Sends the panel's errors to the Orchestrator's Errors.md, and keeps the ones it could not send for the next try. */
export class ErrorReports {
  readonly #port: () => ErrorLogPort | null;
  readonly #lastSeen = new Map<string, number>();
  #unsent: PanelError[] = [];
  #sending: Promise<void> | null = null;

  constructor(port: () => ErrorLogPort | null) {
    this.#port = port;
  }

  record(details: ErrorDetails): void {
    const error = toPanelError(details);
    if (!error || this.#isRepeat(error)) return;

    this.#unsent = [...this.#unsent, error].slice(-MAX_PANEL_ERRORS);
    void this.flush();
  }

  /** Never rejects: what the Orchestrator did not take stays here. */
  flush(): Promise<void> {
    this.#sending ??= this.#send().finally(() => {
      this.#sending = null;
    });
    return this.#sending;
  }

  /** The Orchestrator's log, then the panel's errors that are not in it. */
  async view(): Promise<ErrorLogView> {
    await this.flush();
    const orchestratorLog = await this.#port()
      ?.read()
      .catch(() => null);
    const unsent = this.#unsent.map((error) =>
      errorLogLine({ at: error.at, level: error.level, origin: 'Not in Errors.md', summary: panelErrorSummary(error) }),
    );
    return {
      log: [orchestratorLog, ...unsent].filter(Boolean).join('\n'),
      hasOrchestratorLog: typeof orchestratorLog === 'string',
    };
  }

  async #send(): Promise<void> {
    while (this.#unsent.length > 0) {
      const batch = this.#unsent;
      const isTaken = await this.#add(batch);
      if (!isTaken) return;

      this.#unsent = this.#unsent.filter((error) => !batch.includes(error));
    }
  }

  async #add(errors: readonly PanelError[]): Promise<boolean> {
    const port = this.#port();
    if (!port) return false;

    try {
      await port.add(errors);
      return true;
    } catch {
      // The Orchestrator is off or older than this route. Recording that would only add to the same list.
      return false;
    }
  }

  #isRepeat(error: PanelError): boolean {
    const summary = panelErrorSummary(error);
    const last = this.#lastSeen.get(summary);
    if (last !== undefined && error.at - last < REPEAT_MS) return true;

    this.#lastSeen.set(summary, error.at);
    return false;
  }
}

let active: ErrorReports | undefined;

export function startErrorReports(reports: ErrorReports): void {
  active = reports;
}

/** Does nothing before the start, so code that also runs in a worker or a test may call it. */
export function reportError(details: ErrorDetails): void {
  active?.record(details);
}

export function errorLogView(): Promise<ErrorLogView> {
  return active?.view() ?? Promise.resolve({ log: '', hasOrchestratorLog: false });
}

/** Errors that no code caught. `page` is the plugin's own window, so Logseq's errors do not come here. */
export function watchUncaughtErrors(page: Pick<EventTarget, 'addEventListener'>, signal?: AbortSignal): void {
  const options = signal ? { signal } : undefined;
  page.addEventListener(
    'error',
    (event) => reportError({ source: 'uncaught', error: (event as ErrorEvent).error }),
    options,
  );
  page.addEventListener(
    'unhandledrejection',
    (event) => reportError({ source: 'uncaught', error: (event as PromiseRejectionEvent).reason }),
    options,
  );
}

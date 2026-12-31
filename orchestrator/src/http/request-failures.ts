import type { IncomingMessage } from 'node:http';
import { HTTP_STATUS } from '../../../core/src/contracts/http-status.ts';
import { errorReason } from '../../../core/src/observability/error-reasons.ts';
import { toMilliseconds } from '../../../core/src/shared/units.ts';
import { safeException } from '../observability/orchestrator-logger/graph-exception.ts';
import { log } from '../observability/orchestrator-logger/index.ts';
import { routeName } from './routes/api-router.ts';

/** A panel that asks again and again must not fill the error log with one and the same line. */
const REPEAT_MS = toMilliseconds({ minutes: 10 });

/**
 * Writes failed requests to the error log. A path can hold a chat id and an error can echo what the user wrote, so
 * neither is kept: only the route's pattern, the status and a fixed word for the reason.
 */
export class RequestFailures {
  readonly #lastLogged = new Map<string, number>();

  record(request: IncomingMessage, status: number, error?: unknown): void {
    const route = routeName(request);
    const reason = error instanceof Error ? errorReason(error.message) : undefined;

    if (status === HTTP_STATUS.internalServerError) {
      log.error('request failed', { route, status, reason, ...safeException(error) });
      return;
    }

    if (this.#isRepeat(`${route} ${status} ${reason}`)) return;

    log.warn('request refused', { route, status, reason });
  }

  #isRepeat(failure: string): boolean {
    const now = Date.now();
    const last = this.#lastLogged.get(failure);
    if (last !== undefined && now - last < REPEAT_MS) return true;

    this.#lastLogged.set(failure, now);
    return false;
  }
}

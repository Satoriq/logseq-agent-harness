import type { AppConnection, Refusal } from '../../../../core/src/contracts/connected-apps.ts';
import { isRecord } from '../../../../core/src/shared/guards.ts';
import { RUNNING_WINDOW_MS, TOOL_CALL_METHOD } from './connected-apps-constants.ts';

/** One graph in one app. */
export type ConnectionId = { client: string; server: string };

function keyOf({ client, server }: ConnectionId): string {
  return `${client} ${server}`;
}

/** When each connection was last heard from, and why its latest tool call was refused. No message and no note, and only until the Orchestrator stops. */
export class AppActivity {
  readonly #seenAt = new Map<string, number>();
  readonly #usedAt = new Map<string, number>();
  readonly #refusals = new Map<string, Refusal & { at: number }>();
  readonly #now: () => number;

  constructor(now: () => number) {
    this.#now = now;
  }

  record(connection: ConnectionId, message: unknown): void {
    const key = keyOf(connection);
    this.#seenAt.set(key, this.#now());
    if (!isRecord(message) || message.method !== TOOL_CALL_METHOD) return;

    this.#usedAt.set(key, this.#now());
    this.#refusals.delete(key);
  }

  recordRefusal(connection: ConnectionId, refusal: Refusal): void {
    this.#refusals.set(keyOf(connection), { ...refusal, at: this.#now() });
  }

  forget(connection: ConnectionId): void {
    const key = keyOf(connection);
    this.#seenAt.delete(key);
    this.#usedAt.delete(key);
    this.#refusals.delete(key);
  }

  of(connection: ConnectionId): Pick<AppConnection, 'isRunning' | 'lastUsedAt' | 'lastRefusal'> {
    const key = keyOf(connection);
    const seenAt = this.#seenAt.get(key);
    const lastUsedAt = this.#usedAt.get(key);
    const lastRefusal = this.#refusals.get(key);
    return {
      isRunning: seenAt !== undefined && this.#now() - seenAt < RUNNING_WINDOW_MS,
      ...(lastUsedAt === undefined ? {} : { lastUsedAt }),
      ...(lastRefusal ? { lastRefusal } : {}),
    };
  }
}

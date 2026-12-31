import { setTimeout as sleep } from 'node:timers/promises';
import { MS_PER_MINUTE } from '../../../../../core/src/shared/units.ts';
import type { UsageLimit } from '../../../providers/usage-limit.ts';
import type { RunningTurn } from '../types.ts';
import { FIRST_LIMIT_WAIT_MS, LONGEST_DELAY_MS } from './continue-constants.ts';

/** Doubles with each failure in a row, so that a problem that stays can't use up the user's limit. */
export function growingDelay(failures: number, firstMs: number): number {
  return Math.min(LONGEST_DELAY_MS, firstMs * 2 ** Math.max(0, failures - 1));
}

/** Waits by the clock, a minute at most at a time: a Mac that slept through the reset goes on at once. */
export async function waitUntil(time: number, signal: AbortSignal): Promise<void> {
  while (time > Date.now()) {
    await sleep(Math.min(MS_PER_MINUTE, time - Date.now()), undefined, { signal });
  }
}

/** When each limited provider may be asked again. A limit without a reset time gets a growing delay. */
export class Cooldowns {
  readonly #until: Map<string, number>;
  readonly #misses = new Map<string, number>();

  constructor(saved: Record<string, number> = {}) {
    this.#until = new Map(Object.entries(saved));
  }

  limited(providerId: string, { resetAtMs = 0 }: UsageLimit): void {
    const now = Date.now();
    const isKnown = resetAtMs > now;
    const misses = isKnown ? 0 : (this.#misses.get(providerId) ?? 0) + 1;
    this.#misses.set(providerId, misses);
    this.#until.set(providerId, isKnown ? resetAtMs : now + growingDelay(misses, FIRST_LIMIT_WAIT_MS));
  }

  until(providerId: string): number {
    return this.#until.get(providerId) ?? 0;
  }

  earliest(turns: readonly RunningTurn[]): RunningTurn {
    return turns.reduce((best, turn) => (this.until(turn.provider.id) < this.until(best.provider.id) ? turn : best));
  }

  saved(): Record<string, number> {
    return Object.fromEntries(this.#until);
  }
}

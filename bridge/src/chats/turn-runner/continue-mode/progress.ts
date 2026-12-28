import type { Verdict } from './completion-check.ts';
import { doneCount } from './checklist.ts';
import { CHECKS_WITHOUT_PROGRESS } from './continue-constants.ts';

/** Tells work that moves from work that only says so: by the checklist where there is one, not by the reply's words. */
export class Progress {
  #lastReply: string | undefined;
  #mostDone = -1;
  #checksWithoutProgress = 0;

  isStuck(verdict: Verdict, reply: string): boolean {
    const isRepeated = reply.trim() === this.#lastReply;
    this.#lastReply = reply.trim();
    return this.#hasListStopped(verdict) || isRepeated || verdict.status === 'STALLED';
  }

  #hasListStopped({ checklist }: Verdict): boolean {
    if (checklist.length === 0) return false;

    const done = doneCount(checklist);
    this.#checksWithoutProgress = done > this.#mostDone ? 0 : this.#checksWithoutProgress + 1;
    this.#mostDone = Math.max(this.#mostDone, done);
    return this.#checksWithoutProgress >= CHECKS_WITHOUT_PROGRESS;
  }
}

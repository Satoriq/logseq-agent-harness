import { CompletionLimit } from '../../../providers/usage-limit.ts';
import type { RunningTurn } from '../types.ts';
import { checkRequest, parseVerdict, reviewableText } from './completion-check.ts';
import type { Evidence, Verdict } from './completion-check.ts';
import { CHECK_TRIES, CONTINUE_RUN_TEXT as TEXT } from './continue-constants.ts';
import { notice } from './run-notice.ts';
import type { ContinueDependencies } from './types.ts';
import type { Cooldowns } from './waits.ts';

type AnswerCheckOptions = Pick<ContinueDependencies, 'mayCheck'> & {
  /** The model the user chose to check the work. Without one, each model checks its own answers. */
  chosen: RunningTurn | undefined;
  cooldowns: Cooldowns;
  /** The pause before the next try. */
  retry: (turn: RunningTurn, failures: number) => Promise<void>;
  waitForLimit: (turn: RunningTurn, limited: RunningTurn) => Promise<void>;
};
type CheckOutcome = Verdict | 'limited' | 'failed';

/**
 * Gets the verdict on a saved answer. The chosen model is asked first. When it can't check, the model that wrote the
 * answer does, and the next answer goes to the chosen one again.
 */
export class AnswerCheck {
  readonly #options: AnswerCheckOptions;

  constructor(options: AnswerCheckOptions) {
    this.#options = options;
  }

  /** A limit of every checker is waited out. Anything else that goes wrong gets a few tries, then there is no verdict. */
  async verdict(turn: RunningTurn, evidence: Evidence): Promise<Verdict | undefined> {
    const { chosen, retry } = this.#options;
    let checkers = chosen ? [chosen, turn] : [turn];

    for (let failures = 0; failures < CHECK_TRIES;) {
      const checker = await this.#available(turn, checkers);
      const outcome = await this.#ask(turn, checker, evidence);
      if (outcome === 'limited') continue;
      if (outcome !== 'failed') return outcome;

      if (checker === chosen) {
        checkers = [turn];
        continue;
      }

      failures++;
      if (failures === CHECK_TRIES) return undefined;

      turn.active.report?.({ state: 'running', summary: TEXT.checkRetry });
      await retry(turn, failures);
    }

    return undefined;
  }

  /** The first one without a limit. When all have one, the one whose limit ends first, after the wait. */
  async #available(turn: RunningTurn, checkers: RunningTurn[]): Promise<RunningTurn> {
    const { cooldowns, waitForLimit } = this.#options;
    const ready = checkers.find(({ provider }) => cooldowns.until(provider.id) <= Date.now());
    if (ready) return ready;

    const earliest = cooldowns.earliest(checkers);
    notice(turn, TEXT.checkLimited);
    await waitForLimit(turn, earliest);
    turn.active.report?.({ state: 'running', summary: TEXT.checkAgain });
    return earliest;
  }

  async #ask(turn: RunningTurn, checker: RunningTurn, evidence: Evidence): Promise<CheckOutcome> {
    const { signal } = turn.active.controller;
    const { provider, modelId } = checker;
    signal.throwIfAborted();
    const isAllowed = await this.#isAllowed(turn, checker, evidence);
    signal.throwIfAborted();

    if (!isAllowed) {
      notice(turn, TEXT.checkerKeptOut(provider.label));
      return 'failed';
    }

    notice(turn, TEXT.checking(provider.label, modelId));

    try {
      const answer = await provider.complete?.(checkRequest(checker, evidence));
      const verdict = parseVerdict(answer ?? '');
      if (verdict) return verdict;
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof CompletionLimit) return this.#limited(turn, checker, error);
    }

    if (checker !== turn) notice(turn, TEXT.checkerFailed(provider.label));

    return 'failed';
  }

  #limited(turn: RunningTurn, { provider }: RunningTurn, { limit }: CompletionLimit): 'limited' {
    this.#options.cooldowns.limited(provider.id, limit);
    notice(turn, TEXT.limitReached(provider.label));
    return 'limited';
  }

  /** A provider already has what it wrote itself. The other one gets it only after the banned-words review. */
  async #isAllowed(turn: RunningTurn, checker: RunningTurn, evidence: Evidence): Promise<boolean> {
    if (checker.provider.id === turn.provider.id) return true;

    return this.#options.mayCheck(checker, reviewableText(evidence));
  }
}

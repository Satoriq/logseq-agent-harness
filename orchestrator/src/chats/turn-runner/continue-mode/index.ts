import { ORCHESTRATOR_EVENT } from '../../../../../core/src/contracts/orchestrator-events.ts';
import type { ChecklistItem, SavedContinue } from '../../../../../core/src/contracts/chat-records.ts';
import { SeparateSession } from '../../../providers/separate-session.ts';
import type { UsageLimit } from '../../../providers/usage-limit.ts';
import { addUsage } from '../../../providers/turn-usage.ts';
import type { TurnOutcome } from '../turn-execution.ts';
import type { OtherTurnModel, RunningTurn } from '../types.ts';
import { AnswerCheck } from './answer-check.ts';
import { describeOpenWork, doneCount } from './checklist.ts';
import type { Verdict } from './completion-check.ts';
import {
  CONTINUE_RUN_TEXT as TEXT,
  FIRST_RETRY_MS,
  FRESH_SESSION_EVERY,
  MAX_COMMAND_SUMMARY_CHARS,
  OUTAGES_BEFORE_ERROR,
  REPLY_SEPARATOR,
} from './continue-constants.ts';
import { Progress } from './progress.ts';
import { notice } from './run-notice.ts';
import { RunWatch } from './run-watch.ts';
import type { Attempt, AttemptResult, ContinueDependencies } from './types.ts';
import { Cooldowns, growingDelay, waitUntil } from './waits.ts';

export type { Attempt, AttemptResult, ContinueDependencies } from './types.ts';

const UNFINISHED_GOAL = /Goal status: (?:blocked|continuing)|Goal paused/u;

/** One queue slot, cancellation signal and approval scope. No automatic turn is enqueued. */
export async function runContinuing(primary: RunningTurn, dependencies: ContinueDependencies): Promise<TurnOutcome> {
  const watch = new RunWatch(primary);

  try {
    return await new ContinueRun(primary, dependencies, watch).finish();
  } finally {
    watch.stop();
  }
}

/** The same turn with the other provider in it. Fast mode is an option of the chat's own model. */
function turnWith(primary: RunningTurn, other: OtherTurnModel): RunningTurn {
  return { ...primary, ...other, options: { ...primary.options, fast: false } };
}

/**
 * Repeats a request until a separate check finds every result, waiting out usage limits and outages. The session is
 * kept from one attempt to the next, and replaced only when the work is stuck.
 */
class ContinueRun {
  readonly #primary: RunningTurn;
  readonly #dependencies: ContinueDependencies;
  readonly #watch: RunWatch;
  readonly #choices: RunningTurn[];
  readonly #cooldowns: Cooldowns;
  readonly #check: AnswerCheck;
  /** By provider: none for the chat's own session. */
  readonly #sessions = new Map<string, SeparateSession>();
  readonly #checklists: Map<string, ChecklistItem[]>;
  readonly #progress = new Map<string, Progress>();
  #attempts: number;
  #previous: string | undefined;
  #openWork: Attempt['openWork'];
  #usage = {};
  #stalls = 0;
  #outages = 0;

  constructor(primary: RunningTurn, dependencies: ContinueDependencies, watch: RunWatch) {
    const { backup, checker, saved } = primary.continuation ?? {};
    this.#primary = primary;
    this.#dependencies = dependencies;
    this.#watch = watch;
    this.#choices = [primary];

    if (backup) {
      this.#choices.push(turnWith(primary, backup));
      this.#sessions.set(backup.provider.id, new SeparateSession());
    }

    this.#cooldowns = new Cooldowns(saved?.limits);
    this.#check = new AnswerCheck({
      chosen: checker && turnWith(primary, checker),
      cooldowns: this.#cooldowns,
      mayCheck: dependencies.mayCheck,
      retry: (turn, failures) => this.#wait(turn, Date.now() + this.#retryDelay(failures)),
      waitForLimit: (turn, limited) => this.#waitForLimit(turn, limited),
    });
    this.#checklists = new Map(Object.entries(saved?.checklists ?? {}));
    this.#attempts = saved?.attempts ?? 0;
    this.#previous = saved?.previous;
  }

  get #signal(): AbortSignal {
    return this.#primary.active.controller.signal;
  }

  async finish(): Promise<TurnOutcome> {
    let turn = await this.#firstTurn();

    for (;;) {
      this.#signal.throwIfAborted();
      const result = await this.#attempt(turn);
      const { stopReason, fast, messageId } = result;
      const outcome = { stopReason, fast, messageId, usage: this.#usage };
      if (this.#mustPause(turn, result)) return outcome;

      this.#signal.throwIfAborted();
      const target = await this.#choose(turn, result);
      this.#signal.throwIfAborted();
      if (!target) return outcome;

      this.#previous = turn.provider.label;
      turn = target;
      notice(turn, TEXT.continuing(turn.provider.label, turn.modelId));
      if (result.text) turn.events.append(ORCHESTRATOR_EVENT.textDelta, { text: REPLY_SEPARATOR }, turn.turnId);
    }
  }

  /** After a restart of the Orchestrator, first the rest of the wait that it cut off. */
  async #firstTurn(): Promise<RunningTurn> {
    const wait = this.#primary.continuation?.saved?.wait;
    if (!wait) return this.#primary;

    const turn = this.#choices.find(({ provider }) => provider.id === wait.provider) ?? this.#primary;
    const { id } = turn.provider;
    this.#openWork = { provider: id, text: describeOpenWork(this.#checklists.get(id) ?? [], '') };
    notice(turn, TEXT.resumed);
    this.#reportLimit(turn, wait.at);
    await this.#wait(turn, wait.at);
    return turn;
  }

  async #attempt(turn: RunningTurn): Promise<AttemptResult> {
    this.#attempts++;
    await this.#save();
    this.#watch.recorder.startAttempt(turn.provider.id);
    const result = await this.#dependencies.run(turn, {
      number: this.#attempts,
      primary: this.#primary.provider.id,
      previous: this.#previous,
      session: this.#sessions.get(turn.provider.id),
      share: this.#primary.continuation?.input.continueMode?.second?.shareContext === true,
      openWork: this.#openWork,
    });
    this.#usage = addUsage(this.#usage, result.usage);
    return result;
  }

  #mustPause(turn: RunningTurn, result: AttemptResult): boolean {
    const isLost = result.text !== '' && !result.messageId;
    if (!this.#watch.isDeclined && !isLost) return false;

    if (result.usageLimit) notice(turn, TEXT.pausedOnLimit);

    turn.active.report?.(
      this.#watch.isDeclined
        ? { state: 'warning', summary: TEXT.declined }
        : { state: 'error', summary: TEXT.notSaved },
    );
    return true;
  }

  /** Who goes on, after any wait. Undefined ends the run. */
  async #choose(turn: RunningTurn, result: AttemptResult): Promise<RunningTurn | undefined> {
    const { stopReason, usageLimit, isTemporary } = result;
    if (stopReason === 'error' && usageLimit) return this.#afterLimit(turn, usageLimit);
    if (stopReason === 'error' && isTemporary) return this.#afterOutage(turn);
    if (stopReason !== 'end') return undefined;

    this.#outages = 0;
    if (turn.command) return void this.#reportCommand(turn, result.text);
    if (!result.text.trim()) return this.#afterStall(turn, TEXT.noAnswer);

    return this.#afterAnswer(turn, result);
  }

  #reportCommand({ active }: RunningTurn, text: string): void {
    active.report?.({
      state: UNFINISHED_GOAL.test(text) ? 'warning' : 'finished',
      summary: text.slice(-MAX_COMMAND_SUMMARY_CHARS),
    });
  }

  async #afterLimit(turn: RunningTurn, limit: UsageLimit): Promise<RunningTurn> {
    this.#cooldowns.limited(turn.provider.id, limit);
    notice(turn, TEXT.limitReached(turn.provider.label));
    const target = this.#cooldowns.earliest(this.#choices);
    await this.#waitForLimit(target);
    target.active.report?.({ state: 'running', summary: TEXT.resuming(target.provider.label) });
    return target;
  }

  /** The request stays with this provider: the user agreed to the other one for usage limits only. */
  async #afterOutage(turn: RunningTurn): Promise<RunningTurn> {
    this.#outages++;
    const time = Date.now() + this.#retryDelay(this.#outages);
    const summary = TEXT.outage(turn.provider.label, time);
    turn.active.report?.({ state: this.#outages < OUTAGES_BEFORE_ERROR ? 'running' : 'error', summary });
    notice(turn, summary);
    await this.#wait(turn, time);
    return turn;
  }

  async #afterAnswer(turn: RunningTurn, result: AttemptResult): Promise<RunningTurn | undefined> {
    const { active, provider } = turn;

    if (!provider.complete || !result.task) {
      active.report?.({ state: 'warning', summary: TEXT.noCheck });
      return undefined;
    }

    const { id } = provider;
    const recorded = this.#watch.recorder.of(id);
    const verdict = await this.#check.verdict(turn, { result, recorded, checklist: this.#checklists.get(id) });
    if (!verdict) return void this.#needsUser(turn, TEXT.checkFailed);
    if (verdict.status === 'BLOCKED') return void this.#needsUser(turn, verdict.summary || TEXT.inputNeeded);
    if (verdict.status !== 'DONE') return this.#afterUnfinished(turn, verdict, result.text);

    active.report?.({ state: 'finished', summary: verdict.summary || TEXT.finished });
    return undefined;
  }

  #needsUser(turn: RunningTurn, reason: string): void {
    turn.active.report?.({ state: 'warning', summary: reason });
    notice(turn, reason);
  }

  async #afterUnfinished(turn: RunningTurn, verdict: Verdict, reply: string): Promise<RunningTurn> {
    const { checklist } = verdict;
    const { id } = turn.provider;
    if (checklist.length > 0) this.#checklists.set(id, checklist);

    this.#openWork = { provider: id, text: describeOpenWork(checklist, verdict.summary) };

    const progress = this.#progress.get(id) ?? new Progress();
    this.#progress.set(id, progress);
    const said = verdict.summary || TEXT.remaining;
    const summary = checklist.length > 0 ? TEXT.progress(doneCount(checklist), checklist.length, said) : said;
    if (progress.isStuck(verdict, reply)) return this.#afterStall(turn, summary);

    this.#stalls = 0;
    turn.active.report?.({ state: 'running', summary });
    return turn;
  }

  /** Never ends the run: that is the user's decision. Each stall in a row waits longer. */
  async #afterStall(turn: RunningTurn, summary: string): Promise<RunningTurn> {
    this.#stalls++;

    if (this.#stalls % FRESH_SESSION_EVERY === 0) {
      this.#sessions.set(turn.provider.id, new SeparateSession());
      notice(turn, TEXT.freshSession);
    }

    const time = Date.now() + this.#retryDelay(this.#stalls);
    turn.active.report?.({ state: 'warning', summary: TEXT.stalled(time, summary) });
    await this.#wait(turn, time);
    return turn;
  }

  /** `turn` goes on after a restart. The limit can be that of the model that checks its answers. */
  async #waitForLimit(turn: RunningTurn, limited = turn): Promise<void> {
    const time = this.#cooldowns.until(limited.provider.id);
    if (time <= Date.now()) return;

    this.#reportLimit(limited, time);
    notice(turn, TEXT.waiting(limited.provider.label, time));
    await this.#wait(turn, time);
  }

  #reportLimit(turn: RunningTurn, time: number): void {
    turn.active.report?.({ state: 'running', limited: true, summary: TEXT.limitWait(turn.provider.label, time) });
  }

  #retryDelay(failures: number): number {
    return growingDelay(failures, this.#dependencies.firstRetryMs ?? FIRST_RETRY_MS);
  }

  /** The wait is on disk while it lasts. */
  async #wait(turn: RunningTurn, time: number): Promise<void> {
    await this.#save({ provider: turn.provider.id, at: time });
    await waitUntil(time, this.#signal);
    await this.#save();
  }

  #save(wait?: SavedContinue['wait']): Promise<void> {
    return this.#dependencies.save({
      attempts: this.#attempts,
      limits: this.#cooldowns.saved(),
      checklists: Object.fromEntries(this.#checklists),
      ...(wait ? { wait } : {}),
      ...(this.#previous ? { previous: this.#previous } : {}),
    });
  }
}

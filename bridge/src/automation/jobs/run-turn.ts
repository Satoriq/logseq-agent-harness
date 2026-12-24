import type { ApprovalView } from '../../../../core/src/contracts/approval.ts';
import type { JobRun } from '../../../../core/src/contracts/scheduled-jobs.ts';
import type { StartTurnInput } from '../../chats/turn-runner/index.ts';
import { finishedReply, followChanges } from '../unattended-turn.ts';
import { MAX_RUN_MS, NOTHING_NEW } from './jobs-constants.ts';
import type { JobDependencies } from './types.ts';

/** One turn in the chat of a run, which nobody watches. */

type RunTurn = {
  run: JobRun;
  chatId: string;
  request: StartTurnInput;
  onCard: (card: ApprovalView | undefined, chatId: string) => void;
};
/** `reply` is null when the model stopped before it had an answer. */
export type TurnEnd = { turnId: string; reply: string | null; isTooLong: boolean };

const DECORATION = /[*`"'.\s]/gu;

/** Small models like to put it in bold or in quotes. */
export function isNothingNew(reply: string): boolean {
  return reply.replaceAll(DECORATION, '') === NOTHING_NEW;
}

/** Stops a turn that works too long. The clock stands still while a card waits for the user. */
class RunClock {
  readonly #stop: () => void;
  #timer: NodeJS.Timeout | undefined;
  isOver = false;

  constructor(stop: () => void) {
    this.#stop = stop;
    this.start();
  }

  start(): void {
    this.pause();
    this.#timer = setTimeout(() => {
      this.isOver = true;
      this.#stop();
    }, MAX_RUN_MS);
    this.#timer.unref();
  }

  pause(): void {
    clearTimeout(this.#timer);
  }
}

/** Adds the changes that were let through to the run. */
export async function runTurn(
  dependencies: Pick<JobDependencies, 'turns' | 'approvals' | 'store'>,
  { run: record, chatId, request, onCard }: RunTurn,
): Promise<TurnEnd> {
  const run = record;
  const { turns, store } = dependencies;
  const clock = new RunClock(() => void turns.cancel(chatId));
  const changes = followChanges(dependencies, chatId, (card) => {
    if (card) clock.pause();
    else clock.start();

    onCard(card, chatId);
  });

  try {
    const { turnId, done } = await turns.start(chatId, request);
    await done;
    if (changes.applied() > 0) run.changes = (run.changes ?? 0) + changes.applied();

    return { turnId, reply: await finishedReply(store, chatId, turnId), isTooLong: clock.isOver };
  } finally {
    clock.pause();
    changes.stop();
  }
}

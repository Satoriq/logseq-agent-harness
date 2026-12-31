import type { JobRun } from '../../../../core/src/contracts/scheduled-jobs.ts';
import { log } from '../../observability/orchestrator-logger/index.ts';
import { safeException } from '../../observability/orchestrator-logger/graph-exception.ts';
import type { JobDependencies } from './types.ts';

/** The chat of a run goes with the run, unless the user went on writing in it. */
export function forgetRunChats(
  { store, turns }: Pick<JobDependencies, 'store' | 'turns'>,
  runs: readonly JobRun[],
): void {
  for (const { chatId } of runs) {
    if (!chatId) continue;

    void store
      .messages(chatId)
      .then((messages) => {
        const isUsed = messages.some(({ role, meta }) => role === 'user' && meta?.mode === undefined);
        return isUsed ? undefined : turns.deleteChat(chatId);
      })
      .catch((error: unknown) => log.warn('could not remove the chat of an old run', safeException(error)));
  }
}

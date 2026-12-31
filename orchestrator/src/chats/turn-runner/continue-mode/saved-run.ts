import { log } from '../../../observability/orchestrator-logger/index.ts';
import type { ChatStore } from '../../chat-store/index.ts';
import { queuedTurnFrom } from '../turn-queue.ts';
import type { RunningTurn } from '../types.ts';
import type { ContinueDependencies } from './types.ts';

/** Keeps a run with its chat. A disk that can't be written costs the restart safety, not the run. */
export function continueSaver(
  store: ChatStore,
  { chatId, turnId, continuation }: RunningTurn,
  graph: string | null | undefined,
): ContinueDependencies['save'] {
  return async (state) => {
    if (!continuation) return;

    // The attachments are in the transcript, from which every later attempt rebuilds the message.
    const input = { ...continuation.input, attachments: [] };
    const request = { ...queuedTurnFrom(input), id: turnId, graph };

    try {
      await store.update(chatId, { continuing: { ...state, request } });
    } catch {
      log.warn('could not save a Continue run');
    }
  };
}

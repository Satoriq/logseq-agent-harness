import { ORCHESTRATOR_EVENT } from '../../../../core/src/contracts/orchestrator-events.ts';
import type { OrchestratorEvent, ChatState } from '../../contracts/plugin-contracts.ts';
import type { PendingApproval } from '../approval-cards/types.ts';
import { needsReview } from '../approval-cards/approval-card-view.ts';
import { historyItems, type HistoryItem } from './history-items.ts';

/** What a tab shows about its chat. `banned`: a card about a banned word waits for you. */
export type ChatStatus = 'banned' | 'waiting' | 'working' | 'failed' | 'finished';

/** How the newest reply ended. Null before the first one, while one runs, and after your Stop. */
export type TurnOutcome = 'finished' | 'failed' | null;

const STOPPED_TURN_REASON = /stop|cancel|abort|timeout/i;

export function isStoppedTurn(stopReason: string): boolean {
  return STOPPED_TURN_REASON.test(stopReason);
}

function outcomeOf(stopReason = 'end'): TurnOutcome {
  if (stopReason === 'end') return 'finished';

  return isStoppedTurn(stopReason) ? null : 'failed';
}

export function outcomeAfterEvent(previous: TurnOutcome, event: OrchestratorEvent): TurnOutcome {
  if (event.type === ORCHESTRATOR_EVENT.turnStart) return null;
  if (event.type === ORCHESTRATOR_EVENT.turnEnd) return outcomeOf(event.data.stopReason);

  return event.type === ORCHESTRATOR_EVENT.error || event.type === ORCHESTRATOR_EVENT.turnQueueFailed
    ? 'failed'
    : previous;
}

function outcomeAfterItem(previous: TurnOutcome, item: HistoryItem): TurnOutcome {
  if (item.kind === 'event') return outcomeAfterEvent(previous, item.event);

  return item.message.role === 'assistant' ? outcomeOf(item.message.meta?.stopReason) : null;
}

/** A turn that began and never ended was cut off by a restart of the Orchestrator. */
function wasCutOff(items: readonly HistoryItem[]): boolean {
  const last = [...items]
    .reverse()
    .find(
      (item) =>
        (item.kind === 'message' && item.message.role === 'assistant') ||
        (item.kind === 'event' &&
          (item.event.type === ORCHESTRATOR_EVENT.turnStart || item.event.type === ORCHESTRATOR_EVENT.turnEnd)),
    );
  return last?.kind === 'event' && last.event.type === ORCHESTRATOR_EVENT.turnStart;
}

/** How the newest reply of a stored chat ended. */
export function storedOutcome(state: ChatState): TurnOutcome {
  if (state.busy) return null;

  const items = historyItems(state);
  return wasCutOff(items) ? 'failed' : items.reduce(outcomeAfterItem, null);
}

type ChatStatusInput = {
  isBusy: boolean;
  cards: readonly PendingApproval[];
  outcome: TurnOutcome;
  /** You looked at the chat since its newest reply ended. */
  isSeen: boolean;
};

/** A question for you outranks the work around it, and a banned word outranks other questions. */
export function chatStatus({ isBusy, cards, outcome, isSeen }: ChatStatusInput): ChatStatus | null {
  const waiting = cards.filter(needsReview);
  if (waiting.some((card) => card.kind === 'banned')) return 'banned';
  if (waiting.length > 0) return 'waiting';

  if (isBusy) return 'working';

  return outcome === 'finished' && isSeen ? null : outcome;
}

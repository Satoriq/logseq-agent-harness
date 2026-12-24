import type { Approvals } from '../approvals/approval-queue/index.ts';
import type { ApprovalView } from '../../../core/src/contracts/approval.ts';
import { messageText } from '../chats/chat-store/index.ts';
import type { ChatStore } from '../chats/chat-store/index.ts';
import type { TurnRunner } from '../chats/turn-runner/index.ts';

/** What a reply needs that nobody is watching: an @ai answer or the run of a job. */

type Followed = { turns: TurnRunner; approvals: Approvals };

/**
 * A change gets the same card as in a chat. Nothing has to show this chat, so it is watched here
 * (approvals need a watcher), and `onCard` hears about the card that waits, so the Inbox can show it.
 */
export function followChanges(
  { turns, approvals }: Followed,
  chatId: string,
  onCard: (card: ApprovalView | undefined) => void,
): { applied: () => number; stop: () => void } {
  let appliedCount = 0;
  let shownId: string | undefined;
  const detachUi = approvals.uiAttach(chatId);
  const unsubscribe = turns.eventLog(chatId).subscribe((event) => {
    if (event.type === 'approval.request' && event.data.auto !== true) {
      shownId = event.data.id;
      onCard(event.data);
    }

    if (event.type !== 'approval.resolved') return;
    if (event.data.outcome === 'applied') appliedCount += 1;

    if (shownId === event.data.id) {
      shownId = undefined;
      onCard(undefined);
    }
  });
  return {
    applied: () => appliedCount,
    stop: () => {
      unsubscribe();
      detachUi();
    },
  };
}

/** The turn's answer, or null when it is empty or stopped early. */
export async function finishedReply(store: ChatStore, chatId: string, turnId: string): Promise<string | null> {
  const message = (await store.messages(chatId)).findLast(
    (candidate) => candidate.role === 'assistant' && candidate.meta?.turnId === turnId,
  );
  const reply = message ? messageText(message).trim() : '';
  return reply !== '' && message?.meta?.stopReason === 'end' ? reply : null;
}

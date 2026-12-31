import { audienceLookup, transcriptFor } from '../chat-store/index.ts';
import type { ChatShare, StoredMessage } from '../chat-store/index.ts';

type Handoff = { from: string; to: string; shares: Record<string, ChatShare> | undefined };

/** Whether the user was asked to share this message with a provider and said no. */
function isRefused(share: ChatShare | undefined, index: number): boolean {
  return share !== undefined && index >= share.upTo && index < share.asked;
}

/**
 * What "Pass current chat context" hands to the second provider: what it could see anyway, and what the first
 * cloud provider was told. Messages for a local model stay out even when the user shared them with the first one,
 * because they can quote private notes. So do messages the user refused to share with the second one.
 */
export function historyForHandoff(messages: StoredMessage[], { from, to, shares }: Handoff): StoredMessage[] {
  const visibleTo = (id: string): Set<StoredMessage> =>
    new Set(transcriptFor(messages, { id, locality: 'cloud' }, shares?.[id]?.upTo));
  const receiverSees = visibleTo(to);
  const senderSees = visibleTo(from);
  const audienceOf = audienceLookup(messages);
  return messages.filter(
    (message, index) =>
      receiverSees.has(message) ||
      (senderSees.has(message) && audienceOf(message).locality === 'cloud' && !isRefused(shares?.[to], index)),
  );
}

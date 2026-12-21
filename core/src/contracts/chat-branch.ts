/** Branching a chat: a new chat that starts with the messages up to one reply. Used by both engines. */

const BRANCH_TITLE_PREFIX = 'Branch: ';

/** A branch of a branch keeps one prefix, so its title still says what the chat is about. */
export function branchTitle(title: string): string {
  return title.startsWith(BRANCH_TITLE_PREFIX) ? title : `${BRANCH_TITLE_PREFIX}${title}`;
}

/** The messages up to and including that reply. Null when the chat has no such reply. */
export function messagesThroughReply<Message extends { id: string; role: 'user' | 'assistant' }>(
  messages: readonly Message[],
  replyId: string,
): Message[] | null {
  const index = messages.findIndex(({ id, role }) => id === replyId && role === 'assistant');
  return index === -1 ? null : messages.slice(0, index + 1);
}

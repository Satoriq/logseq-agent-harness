import { CHAT_PAGE, CHAT_TOPICS_HEADING, FULL_CHAT_HEADING, USER_MESSAGE_LABEL } from '../contracts/chat-memory.ts';
import { chainOf } from '../graph/graph-entities.ts';
import type { GNode } from '../graph/graph-entities-types.ts';

/**
 * Where a block is in the saved chats. On that page each chat is one block with a sentence about it. Under it are the
 * summary and a "Full chat" heading, and under that heading its messages.
 */

export type PastChatPart = 'summary' | 'question' | 'answer';

/** What of a chat is searched together with the notes. The answers have an index of their own. */
const PARTS_AMONG_NOTES: ReadonlySet<PastChatPart> = new Set(['summary', 'question']);

/** `root` is the id of the block that starts the chat. */
export type PastChatBlock = { part: PastChatPart; root: string };

export function isAmongNotes({ part }: PastChatBlock): boolean {
  return PARTS_AMONG_NOTES.has(part);
}

export function isUserMessage({ title }: GNode): boolean {
  return title.startsWith(USER_MESSAGE_LABEL);
}

export function isOnChatPage(node: GNode): boolean {
  return (chainOf(node).at(-1) ?? node).title === CHAT_PAGE;
}

export function isChatPage(node: GNode): boolean {
  return node.title === CHAT_PAGE && chainOf(node).length === 0;
}

/** Whether a block belongs to one of these saved chats, given by the block that each starts with. */
export function isInChats(node: GNode, roots: ReadonlySet<string>): boolean {
  if (!isOnChatPage(node)) return false;

  return [node, ...chainOf(node)].some(({ uuid }) => uuid !== null && roots.has(uuid.toLowerCase()));
}

/** Null for a block that is no part of a chat: the page itself, its topics, or the heading over the messages. */
export function pastChatBlock(node: GNode): PastChatBlock | null {
  if (!isOnChatPage(node)) return null;

  const [root, section, message] = [node, ...chainOf(node)].reverse().slice(1);
  if (!root?.uuid || root.title === CHAT_TOPICS_HEADING) return null;

  const start = root.uuid.toLowerCase();
  if (section?.title.startsWith(FULL_CHAT_HEADING) !== true) return { part: 'summary', root: start };
  if (message === undefined) return null;

  return { part: isUserMessage(message) ? 'question' : 'answer', root: start };
}

import { FULL_CHAT_HEADING, USER_MESSAGE_LABEL } from '../../../../core/src/contracts/chat-memory.ts';
import type { ModelChoice } from '../../../../core/src/contracts/orchestrator-settings.ts';
import { formatDate } from '../../graph/graph-entities/index.ts';

/** `provider` and `model` wrote the message. The user's own have none, and neither do very old answers. */
export type ChatMessage = { role: string; text: string; at: number; provider?: string; model?: string };

const isAnswer = ({ role }: ChatMessage): boolean => role !== 'user';

/** Names every local day with a message, because a search for a day has to find a chat that went on later. */
export function fullChatHeading(messages: readonly ChatMessage[], choice: ModelChoice): string {
  const days = messages.map(({ at }) => formatDate(at));
  const models = messages.filter(isAnswer).map(({ model }) => model ?? choice.model);
  return `${FULL_CHAT_HEADING} (${[...new Set([...days, ...models])].join(', ')})`;
}

export function messageBlockText(message: ChatMessage, choice: ModelChoice): string {
  const label = isAnswer(message) ? `${message.provider ?? choice.provider}: ` : USER_MESSAGE_LABEL;
  return `${label}${message.text}`;
}

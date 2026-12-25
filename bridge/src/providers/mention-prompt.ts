import { messageText } from '../chats/chat-store/index.ts';
import { MENTION_INSTRUCTIONS, MENTION_SECTION } from './mention-prompt-constants.ts';
import type { TurnRequest } from './provider-types.ts';

/** The question of a quick @ai reply. What is sent is also what the panel can show afterwards. */
export function captureMention({ messages, model, capture }: TurnRequest, instructions = MENTION_INSTRUCTIONS): string {
  const latest = messages.at(-1);
  if (latest?.role !== 'user') throw new Error('Missing @ai question');

  const question = messageText(latest);
  capture?.({
    model,
    resumed: false,
    sections: [
      { label: MENTION_SECTION.instructions, text: instructions },
      { label: MENTION_SECTION.question, text: question },
    ],
    warnings: [],
  });
  return question;
}

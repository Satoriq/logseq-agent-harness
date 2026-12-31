import { PAUSED_FEATURES } from '../../../../core/src/contracts/paused-features.ts';
import { errorMessage } from '../../../../core/src/shared/errors.ts';
import { CHAT_VIEW_TEXT } from './chat-view-constants.ts';
import type { ViewCallbacks, ViewServices } from './types.ts';

/** Pins one stored reply, and says whether that worked. Never rejects. */
export type PinReply = (replyId: string) => Promise<boolean>;

type PinnedChat = { chatId: () => string | null; tell: (message: string) => void };

/** Nothing while the feature is paused, or for the browser-local engine: the Orchestrator watches pinned answers. */
export function pinReply(
  { engine, orchestrator }: Pick<ViewServices, 'engine' | 'orchestrator'>,
  { onPins }: Pick<ViewCallbacks, 'onPins'>,
  { chatId, tell }: PinnedChat,
): PinReply | undefined {
  if (PAUSED_FEATURES.pinnedAnswers || engine === 'plugin' || !orchestrator) return undefined;

  return async (replyId) => {
    const chat = chatId();
    if (chat === null) return false;

    try {
      onPins?.(await orchestrator.pins.add(chat, replyId));
      return true;
    } catch (error) {
      tell(CHAT_VIEW_TEXT.pinFailed(errorMessage(error, CHAT_VIEW_TEXT.unknownError)));
      return false;
    }
  };
}

/** The button's action. None for a reply that is not stored, or an engine without pinned answers. */
export function pinAction(
  pin: PinReply | undefined,
  replyId: string | undefined,
): (() => Promise<boolean>) | undefined {
  return pin && replyId !== undefined ? () => pin(replyId) : undefined;
}

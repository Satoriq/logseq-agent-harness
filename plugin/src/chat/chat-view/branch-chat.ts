import { errorMessage } from '../../../../core/src/shared/errors.ts';
import { CHAT_VIEW_TEXT } from './chat-view-constants.ts';
import type { ViewCallbacks } from './types.ts';

/** Opens a new chat that goes on from one reply. This chat stays as it is; it only says when that failed. */
export async function branchChat(
  { onBranch }: Pick<ViewCallbacks, 'onBranch'>,
  replyId: string,
  tell: (message: string) => void,
): Promise<void> {
  try {
    await onBranch(replyId);
  } catch (error) {
    tell(CHAT_VIEW_TEXT.branchFailed(errorMessage(error, CHAT_VIEW_TEXT.unknownError)));
  }
}

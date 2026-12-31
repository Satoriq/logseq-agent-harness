import type { Tab } from '../../workspace/tab-layout/index.ts';
import type { Transcript } from './transcript.ts';
import type { ViewServices } from './types.ts';
import { recordWarning } from '../../shared/warning-log/index.ts';
import { CHAT_VIEW_TEXT } from './chat-view-constants.ts';

export async function saveChat(
  orchestrator: ViewServices['orchestrator'],
  chatId: Tab['chatId'],
  transcript: Transcript,
): Promise<void> {
  if (!orchestrator || !chatId) return;

  try {
    const { messages } = await orchestrator.saveChat(chatId);
    if (messages === 0) transcript.addNotice(CHAT_VIEW_TEXT.nothingToSave);
  } catch (error) {
    const message = CHAT_VIEW_TEXT.saveFailed((error as Error).message);
    recordWarning(message, { source: 'save-chat', error, isError: true });
    transcript.addError(message);
  }

  transcript.scrollToEnd();
}

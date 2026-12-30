import type { NativeRagSearchOptions } from '../../engine/native-rag.ts';
import type { RetrievalRequest } from '../../engine/native-huggingface-chat.ts';
import { chatHistoryAccess } from '../../settings/plugin-settings-schema/chat-history-settings.ts';
import type { ChatHistorySettings } from '../../settings/plugin-settings-schema/chat-history-settings.ts';
import { normalMode, readSearchModes } from '../../settings/search-modes/index.ts';
import type { StoredSearchModes } from '../../settings/search-modes/index.ts';

/** How the automatic search before a browser-local reply looks for notes and past chats. */
export function localSearchOptions(
  settings: ChatHistorySettings & StoredSearchModes,
  { project, isMention = false }: RetrievalRequest,
): NativeRagSearchOptions {
  const { mentions, local } = chatHistoryAccess(settings);
  return {
    project,
    pastChats: isMention ? mentions : local,
    chatAnswers: normalMode(readSearchModes(settings)).settings.chatAnswers,
  };
}

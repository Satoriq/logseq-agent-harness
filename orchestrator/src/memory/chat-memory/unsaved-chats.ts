import type { ORCHESTRATOR_EVENT } from '../../../../core/src/contracts/orchestrator-events.ts';
import type { OrchestratorEventPayloads } from '../../../../core/src/contracts/orchestrator-events.ts';
import type { RuntimeStorage } from '../../application/orchestrator-runtime/runtime-services.ts';
import { checkWords, conversation, forbidden } from './state.ts';
import type { Entry } from './state.ts';

type UnsavedChat = { id: string; graph: string; title?: string; wasSaved: boolean };

/** The chat as a warning names it, when a banned word is why it is not saved; undefined for any other reason. */
export async function chatStoppedByBannedWord(
  { store, settings }: Pick<RuntimeStorage, 'store' | 'settings'>,
  entry: Entry,
): Promise<UnsavedChat | undefined> {
  const chat = await store.get(entry.id);
  if (!chat) return undefined;

  const messages = await store.messages(entry.id);
  const blocked = checkWords(await settings.bannedWords());
  if (!forbidden(messages, chat.title, blocked)) return undefined;

  const wasSaved = entry.root !== undefined;
  const preferences = await settings.chatMemory();
  const isSavingOn = conversation(messages).local ? preferences.local : preferences.cloud;
  // Without saving there is nothing to miss, except a copy from before that is now deleted.
  if (!isSavingOn && !wasSaved) return undefined;

  return { id: entry.id, graph: entry.graph, wasSaved, ...(blocked(chat.title) ? {} : { title: chat.title }) };
}

/** One warning for one pass: a new banned word can stop many chats at once. */
export function unsavedChatsWarning(
  chats: readonly UnsavedChat[],
): OrchestratorEventPayloads[typeof ORCHESTRATOR_EVENT.chatNotSaved] | undefined {
  const [first] = chats;
  if (!first) return undefined;

  const singleTitle = chats.length === 1 ? first.title : undefined;
  return {
    count: chats.length,
    chats: chats.map(({ id, graph, title }) => ({ id, graph, ...(title === undefined ? {} : { title }) })),
    removed: chats.filter((chat) => chat.wasSaved).length,
    ...(singleTitle === undefined ? {} : { title: singleTitle }),
  };
}

import type { Provider } from '../../providers/provider-types.ts';
import { removeRunArtifactsForTurns } from '../../runtime/turn-artifacts.ts';
import type { ChatMeta, ChatStore } from '../chat-store/index.ts';
import type { RunningTraces } from './running-traces.ts';
import type { TurnRunnerOptions } from './types.ts';

type DeletionDependencies = Pick<TurnRunnerOptions, 'chatMemory' | 'runDir' | 'onDeleted'> & {
  store: ChatStore;
  traces: RunningTraces;
  providers: Iterable<Provider>;
};
type StoppedChat = { chat: ChatMeta; turnIds: string[]; keepArchive: boolean };

/** Removes a chat whose turns have stopped, with everything the Orchestrator and the providers keep of it. */
export async function deleteStoredChat(
  { store, traces, chatMemory, providers, runDir, onDeleted }: DeletionDependencies,
  { chat, turnIds, keepArchive }: StoppedChat,
): Promise<void> {
  const remainingChats = (await store.list()).filter((candidateChat) => candidateChat.id !== chat.id);
  // Providers first: if that fails, the chat stays, so you can try again.
  for (const provider of providers) await provider.forget?.(remainingChats);
  if (runDir) await removeRunArtifactsForTurns(runDir, turnIds);

  await traces.forget(chat.id);
  await chatMemory?.retainArchive(chat.id, keepArchive);

  try {
    await store.remove(chat.id);
  } catch (error) {
    if (keepArchive) await chatMemory?.retainArchive(chat.id, false);

    throw error;
  }

  await onDeleted?.(chat.id);
  chatMemory?.schedule();
}

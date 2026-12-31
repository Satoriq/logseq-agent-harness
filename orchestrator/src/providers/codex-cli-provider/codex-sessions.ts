import type { ChatMeta, ChatStore, CodexSession } from '../../chats/chat-store/index.ts';
import type { TurnRequest } from '../provider-types.ts';
import { deleteCodexSession } from './codex-process.ts';
import { listOrchestratorSessions, removeSessionFile } from './codex-session-files.ts';

type Usage = Record<string, number>;

/** A chat, or the agent working beside it in a session of its own. */
type SessionOwner = Pick<TurnRequest, 'chatId' | 'separateSession'>;

/** Which Codex session each chat continues, kept in the chat's own metadata. */
export class CodexSessions {
  readonly #store: ChatStore;

  constructor(store: ChatStore) {
    this.#store = store;
  }

  /** A chat owns its thread across model changes and Orchestrator restarts. */
  async current({ chatId, separateSession }: SessionOwner): Promise<CodexSession | null> {
    if (separateSession) return separateSession.codexSession ?? null;

    return (await this.#store.get(chatId))?.codexSession ?? null;
  }

  /** Record the thread for cleanup immediately, then advance the chat only after Codex accepts the input. */
  track(turnRequest: TurnRequest, previous: CodexSession | null, stop: (reason: string) => void) {
    const { chatId, model, turnId } = turnRequest;
    let pending = Promise.resolve();
    let thread: string | undefined;
    const saveFailed = () => stop('could not save the Codex session of this chat');

    return {
      sessionStarted: (id: string) => {
        if ((previous && previous.id !== id) || (thread && thread !== id)) {
          return stop('Codex returned a different thread');
        }

        thread = id;
        pending = this.#remember(chatId, id).catch(saveFailed);
      },
      turnStarted: (id: string) => {
        if (id !== thread) return;

        pending = pending.then(() => this.keep(turnRequest, { ...previous, id, model, turnId })).catch(saveFailed);
      },
      saved: () => pending,
    };
  }

  /** On record as soon as Codex names it, so deleting the chat finds it even if the turn fails. */
  async #remember(chatId: string, sessionId: string): Promise<void> {
    const knownSessions = (await this.#store.get(chatId))?.codexSessions ?? [];
    if (knownSessions.includes(sessionId)) return;

    await this.#store.update(chatId, { codexSessions: [...knownSessions, sessionId] });
  }

  async keep({ chatId, separateSession }: SessionOwner, session: CodexSession | undefined): Promise<void> {
    if (separateSession) separateSession.keepCodex(session);
    else await this.#store.update(chatId, { codexSession: session });
  }

  /** The next message starts a new session with everything this provider may see. */
  async drop(owner: SessionOwner): Promise<void> {
    await this.keep(owner, undefined);
  }
}

/** Codex counts tokens over the whole session; this is the part that came after `earlier`. */
export function usageSince(total: Usage | undefined, earlier: Usage = {}): Usage | undefined {
  if (!total) return undefined;

  return Object.fromEntries(
    Object.entries(total).map(([name, count]) => {
      const added = count - (earlier[name] ?? 0);
      return [name, added < 0 ? count : added];
    }),
  );
}

/**
 * Deletes the orchestrator's Codex sessions that no chat points at: a deleted chat's, and the copies
 * Codex's automatic reviewer made of them. The user's own Codex sessions are never touched.
 */
export async function removeUnusedCodexSessions(
  { binaryPath, cwd }: { binaryPath: string | null; cwd: string },
  retainedChatMetadata: readonly ChatMeta[],
): Promise<void> {
  const activeSessionIds = new Set(
    retainedChatMetadata.flatMap(({ codexSession, codexSessions }) => [codexSession?.id, ...(codexSessions ?? [])]),
  );

  for (const session of await listOrchestratorSessions(cwd)) {
    if (activeSessionIds.has(session.rootId)) continue;

    // Codex also drops what its own database holds about the session. The file goes either way,
    // since an older CLI has no `delete` and Codex may be uninstalled by now.
    if (binaryPath !== null) await deleteCodexSession(binaryPath, cwd, session.id);

    await removeSessionFile(session);
  }
}

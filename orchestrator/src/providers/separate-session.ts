import type { CodexSession } from '../chats/chat-store/index.ts';

/**
 * The CLI session of an agent working beside a chat's own, such as Kraken. It lives as long as that
 * agent, so a second request reaches the same one, and the chat's next message never resumes it.
 */
export class SeparateSession {
  #claudeSessionId: string | undefined;
  #codexSession: CodexSession | undefined;

  get claudeSessionId(): string | undefined {
    return this.#claudeSessionId;
  }

  get codexSession(): CodexSession | undefined {
    return this.#codexSession;
  }

  keepClaude(sessionId: string | undefined): void {
    this.#claudeSessionId = sessionId;
  }

  keepCodex(session: CodexSession | undefined): void {
    this.#codexSession = session;
  }
}

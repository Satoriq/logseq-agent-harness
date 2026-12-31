import type { ChatMeta, ContinueStatus } from '../../../../core/src/contracts/chat-records.ts';
import { log } from '../../observability/orchestrator-logger/index.ts';
import type { ChatStore } from '../chat-store/index.ts';
import { CONTINUE_RUN_TEXT as TEXT } from './continue-mode/continue-constants.ts';
import type { RunningTurn } from './types.ts';

const UNTITLED = 'Untitled chat';

/** The state of every Continue run since the Orchestrator started, and the end of what is saved about one. */
export class ContinueActivity {
  readonly runs = new Map<string, ContinueStatus>();
  readonly #store: ChatStore;

  constructor(store: ChatStore) {
    this.#store = store;
  }

  async begin({ chatId, active }: RunningTurn): Promise<void> {
    const chat = await this.#store.get(chatId).catch(() => null);

    const report: NonNullable<typeof active.report> = (status) => {
      this.runs.set(chatId, { id: chatId, title: chat?.title ?? UNTITLED, ...status });
    };

    Object.assign(active, { report });
    report({ state: 'running', summary: TEXT.started });
  }

  /** The user's Stop also takes the run off the list. */
  async end({ chatId, active }: RunningTurn, stopReason: string): Promise<void> {
    if (active.controller.signal.aborted || stopReason === 'cancelled') this.runs.delete(chatId);
    else if (stopReason !== 'end') active.report?.({ state: 'error', summary: TEXT.failed });

    await this.#clearSaved(chatId);
  }

  async interrupted({ id, title }: ChatMeta, reason?: string): Promise<void> {
    const summary = reason === undefined ? TEXT.interrupted : TEXT.notResumed(reason);
    this.runs.set(id, { id, title: title || UNTITLED, state: 'error', summary });
    await this.#clearSaved(id);
  }

  forget(chatId: string): void {
    this.runs.delete(chatId);
  }

  async #clearSaved(chatId: string): Promise<void> {
    await this.#store.update(chatId, { continuing: undefined }).catch(() => log.warn('could not clear a Continue run'));
  }
}

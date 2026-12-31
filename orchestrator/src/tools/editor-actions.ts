import { ORCHESTRATOR_EVENT, type OrchestratorEventEmitter } from '../../../core/src/contracts/orchestrator-events.ts';
import { randomUUID } from 'node:crypto';
import { isUuid } from '../../../core/src/shared/guards.ts';
import { ToolInputError } from './tool-contracts/index.ts';
import type { ToolContext } from './tool-contracts/index.ts';
import { MAX_FAILURE_DETAIL_CHARS } from '../../../core/src/shared/text-limits.ts';

const DEFAULT_TIMEOUT_MS = 30_000;
/** Without an answer the change goes on: the plugin may be closed, and then nobody is typing in Logseq either. */
const EDITING_TIMEOUT_MS = 1_500;

export type EditorActionsOptions = {
  timeoutMs?: number;
  /** Sends an event on the Connected apps channel, which the plugin follows while Logseq runs. */
  appEvents?: OrchestratorEventEmitter;
  /** Whether a plugin follows that channel now. */
  isWatched?: () => boolean;
  /** The graph the Orchestrator reads. A Logseq window showing another graph ignores the request. */
  graph?: () => string | null;
};

/** `pageUuid` is the identity the plugin checks before it renames. */
export type PageRename = { oldTitle: string; newTitle: string; pageUuid: string };

/**
 * The orchestrator owns policy and approvals; the plugin owns Logseq's UI-only APIs. This tiny
 * request/reply channel lets an approved orchestrator change use an SDK operation (currently rename
 * page) without ever giving a model a direct plugin-control HTTP route. A connected app's
 * request goes on the Connected apps channel, which the plugin follows while Logseq runs.
 */
export class EditorActions {
  readonly timeoutMs: number;
  readonly #appEvents: EditorActionsOptions['appEvents'];
  readonly #graph: EditorActionsOptions['graph'];
  readonly #isWatched: () => boolean;
  readonly #editingQuestions = new Map<string, (uuid: string | null) => void>();
  #pending = new Map<string, { resolve: () => void; reject: (error: Error) => void; timer: NodeJS.Timeout }>();

  constructor(options: EditorActionsOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.#appEvents = options.appEvents;
    this.#graph = options.graph;
    this.#isWatched = options.isWatched ?? (() => false);
  }

  /** The id of the block that has the cursor, null when none does or when no plugin answers. */
  editingBlock(): Promise<string | null> {
    if (!this.#appEvents || !this.#isWatched()) return Promise.resolve(null);

    const id = randomUUID();
    const answer = new Promise<string | null>((resolve) => {
      const finish = (uuid: string | null): void => {
        clearTimeout(timer);
        this.#editingQuestions.delete(id);
        resolve(uuid);
      };

      const timer = setTimeout(() => finish(null), EDITING_TIMEOUT_MS);
      this.#editingQuestions.set(id, finish);
    });
    const graph = this.#graph?.() ?? null;
    this.#appEvents(ORCHESTRATOR_EVENT.editorEditing, { id, ...(graph ? { graph } : {}) });
    return answer;
  }

  #answerEditing(id: string, message: string | undefined): boolean {
    const finish = this.#editingQuestions.get(id);
    finish?.(message && isUuid(message) ? message.toLowerCase() : null);
    return finish !== undefined;
  }

  /** Connected apps can rename only when the Orchestrator has their channel. */
  get forApps(): boolean {
    return this.#appEvents !== undefined;
  }

  async renamePage(toolContext: ToolContext, rename: PageRename): Promise<void> {
    const emit = toolContext.client ? this.#appEvents : toolContext.emit;
    if (!emit) throw new ToolInputError('Renaming a page needs the Logseq AI panel, which controls the Logseq editor.');

    const id = randomUUID();
    const done = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(
          new Error(
            'The Logseq plugin did not confirm the page rename (Logseq may be closed or show a different graph). Nothing else was changed.',
          ),
        );
      }, this.timeoutMs);
      timer.unref();
      this.#pending.set(id, { resolve, reject, timer });
    });
    // The plugin verifies this identity immediately before invoking the SDK. That closes the
    // remaining card-to-editor race where a user could rename/delete and recreate the old title.
    const graph = this.#graph?.() ?? null;
    emit(ORCHESTRATOR_EVENT.editorRenamePage, { id, ...rename, ...(graph ? { graph } : {}) });
    return done;
  }

  /** Called only by the panel-token HTTP route. `message`: why a rename failed, or which block has the cursor. */
  complete(id: string, ok: boolean, message?: string): boolean {
    if (this.#answerEditing(id, message)) return true;

    const pending = this.#pending.get(id);
    if (!pending) return false;

    this.#pending.delete(id);
    clearTimeout(pending.timer);

    if (ok) pending.resolve();
    else {
      pending.reject(
        new Error(message ? message.slice(0, MAX_FAILURE_DETAIL_CHARS) : 'Logseq did not rename the page.'),
      );
    }

    return true;
  }
}

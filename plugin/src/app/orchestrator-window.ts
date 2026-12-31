import { HTTP_STATUS } from '../../../core/src/contracts/http-status.ts';
import { otherWindowMessage } from '../../../core/src/contracts/orchestrator-window.ts';
import type { OrchestratorWindowInfo, WindowReply } from '../../../core/src/contracts/orchestrator-window.ts';
import { OrchestratorError } from '../transport/orchestrator-client/orchestrator-error.ts';
import type { OrchestratorWindowGate } from '../transport/orchestrator-client/types.ts';

const WINDOW_ID_KEY = 'logseq-ai-window';
/** What an older Orchestrator does. */
const ANSWERS_EVERY_WINDOW: WindowReply = { isConnected: true, graph: null };

/** A window keeps its id when it reloads and loses it when it closes: that is what this storage does. */
export function readWindowId(openStorage: () => Storage = () => globalThis.sessionStorage): string {
  try {
    const storage = openStorage();
    const id = storage.getItem(WINDOW_ID_KEY) ?? crypto.randomUUID();
    storage.setItem(WINDOW_ID_KEY, id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

/** The window that has the Orchestrator, by the graph it shows. */
export type OtherWindow = { graph: string | null };

export type OrchestratorWindowRequest = {
  /** The user wants the Orchestrator in this window. Without it the Orchestrator only says whether it is this window's already. */
  take: boolean;
  /** A token from a pairing that just ended, which the settings may not hold yet. */
  token?: string | undefined;
  /** The user chose this other window instead. */
  moveTo?: string;
};

export type OrchestratorWindowOptions = {
  id: string;
  /** Asks the Orchestrator. Null for an older one, which answers every window. */
  ask: (request: OrchestratorWindowRequest) => Promise<WindowReply | null>;
};

/**
 * Whether the Orchestrator works for this Logseq window. It has one window at a time and follows only that one's graph, so
 * the others behave as if there were no Orchestrator until the user opens the panel or the app there, or moves it to them.
 */
export class OrchestratorWindow implements OrchestratorWindowGate {
  readonly id: string;
  readonly #ask: OrchestratorWindowOptions['ask'];
  readonly #listeners = new Set<() => void>();
  readonly #listRequests = new Set<() => void>();
  #isAnswered = false;
  #other: OtherWindow | null = null;
  #windows: readonly OrchestratorWindowInfo[] = [];
  #checking: Promise<void> | null = null;
  /** Changes with every move, so an answer from before one does not undo it. */
  #moves = 0;

  constructor({ id, ask }: OrchestratorWindowOptions) {
    this.id = id;
    this.#ask = ask;
  }

  /** Null while the Orchestrator works for this window, or while nobody could be asked. */
  get other(): OtherWindow | null {
    return this.#other;
  }

  /** The windows the Orchestrator knew at its last answer. */
  get windows(): readonly OrchestratorWindowInfo[] {
    return this.#windows;
  }

  /** Calls back when the Orchestrator comes to this window or leaves it. */
  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Calls back when the Orchestrator reads no note until this window sends its graph and privacy lists. */
  onListsNeeded(listener: () => void): () => void {
    this.#listRequests.add(listener);
    return () => this.#listRequests.delete(listener);
  }

  /** Every request waits for this. The first one connects the window; later ones pass at once. */
  async ready(): Promise<void> {
    if (!this.#isAnswered) await this.check();
    if (this.#other) throw new OrchestratorError(HTTP_STATUS.locked, otherWindowMessage(this.#other.graph));
  }

  /** Asks again. An Orchestrator that does not answer changes nothing: the request that needs it says why. */
  check(): Promise<void> {
    this.#checking ??= this.#askAgain()
      .catch(() => undefined)
      .finally(() => {
        this.#checking = null;
      });
    return this.#checking;
  }

  /** The user opened the panel or the app here, or chose this window. The Orchestrator leaves the one that has it. */
  take(token?: string): Promise<void> {
    return this.#move({ take: true, token });
  }

  /** The user chose one of `windows`. That window notices it by itself. */
  moveTo(id: string): Promise<void> {
    return id === this.id ? this.take() : this.#move({ take: false, moveTo: id });
  }

  /** A request was refused because the user moved the Orchestrator to another window. */
  lost(): void {
    this.#isAnswered = false;
    void this.check();
  }

  async #move(request: OrchestratorWindowRequest): Promise<void> {
    this.#moves++;
    const reply = await this.#ask(request);
    this.#moves++;
    this.#accept(reply);
  }

  async #askAgain(): Promise<void> {
    const moves = this.#moves;
    const reply = await this.#ask({ take: false });
    if (moves === this.#moves) this.#accept(reply);
  }

  #accept(reply: WindowReply | null): void {
    const { isConnected, graph, needsLists, windows = [] } = reply ?? ANSWERS_EVERY_WINDOW;
    this.#windows = windows;
    this.#isAnswered = isConnected;
    this.#setOther(isConnected ? null : { graph });
    if (isConnected && needsLists) for (const listener of this.#listRequests) listener();
  }

  #setOther(other: OtherWindow | null): void {
    const hasMoved = (other === null) !== (this.#other === null);
    this.#other = other;
    if (hasMoved) for (const listener of this.#listeners) listener();
  }
}

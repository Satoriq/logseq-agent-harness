import { HTTP_STATUS } from '../../../core/src/contracts/http-status.ts';
import { otherWindowMessage } from '../../../core/src/contracts/bridge-window.ts';
import type { BridgeWindowInfo, WindowReply } from '../../../core/src/contracts/bridge-window.ts';
import { BridgeError } from '../transport/bridge-client/bridge-error.ts';
import type { BridgeWindowGate } from '../transport/bridge-client/types.ts';

const WINDOW_ID_KEY = 'logseq-ai-window';
/** What an older Bridge does. */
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

/** The window that has the Bridge, by the graph it shows. */
export type OtherWindow = { graph: string | null };

export type BridgeWindowRequest = {
  /** The user wants the Bridge in this window. Without it the Bridge only says whether it is this window's already. */
  take: boolean;
  /** A token from a pairing that just ended, which the settings may not hold yet. */
  token?: string | undefined;
  /** The user chose this other window instead. */
  moveTo?: string;
};

export type BridgeWindowOptions = {
  id: string;
  /** Asks the Bridge. Null for an older one, which answers every window. */
  ask: (request: BridgeWindowRequest) => Promise<WindowReply | null>;
};

/**
 * Whether the Bridge works for this Logseq window. It has one window at a time and follows only that one's graph, so
 * the others behave as if there were no Bridge until the user opens the panel or the app there, or moves it to them.
 */
export class BridgeWindow implements BridgeWindowGate {
  readonly id: string;
  readonly #ask: BridgeWindowOptions['ask'];
  readonly #listeners = new Set<() => void>();
  readonly #listRequests = new Set<() => void>();
  #isAnswered = false;
  #other: OtherWindow | null = null;
  #windows: readonly BridgeWindowInfo[] = [];
  #checking: Promise<void> | null = null;
  /** Changes with every move, so an answer from before one does not undo it. */
  #moves = 0;

  constructor({ id, ask }: BridgeWindowOptions) {
    this.id = id;
    this.#ask = ask;
  }

  /** Null while the Bridge works for this window, or while nobody could be asked. */
  get other(): OtherWindow | null {
    return this.#other;
  }

  /** The windows the Bridge knew at its last answer. */
  get windows(): readonly BridgeWindowInfo[] {
    return this.#windows;
  }

  /** Calls back when the Bridge comes to this window or leaves it. */
  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Calls back when the Bridge reads no note until this window sends its graph and privacy lists. */
  onListsNeeded(listener: () => void): () => void {
    this.#listRequests.add(listener);
    return () => this.#listRequests.delete(listener);
  }

  /** Every request waits for this. The first one connects the window; later ones pass at once. */
  async ready(): Promise<void> {
    if (!this.#isAnswered) await this.check();
    if (this.#other) throw new BridgeError(HTTP_STATUS.locked, otherWindowMessage(this.#other.graph));
  }

  /** Asks again. A Bridge that does not answer changes nothing: the request that needs it says why. */
  check(): Promise<void> {
    this.#checking ??= this.#askAgain()
      .catch(() => undefined)
      .finally(() => {
        this.#checking = null;
      });
    return this.#checking;
  }

  /** The user opened the panel or the app here, or chose this window. The Bridge leaves the one that has it. */
  take(token?: string): Promise<void> {
    return this.#move({ take: true, token });
  }

  /** The user chose one of `windows`. That window notices it by itself. */
  moveTo(id: string): Promise<void> {
    return id === this.id ? this.take() : this.#move({ take: false, moveTo: id });
  }

  /** A request was refused because the user moved the Bridge to another window. */
  lost(): void {
    this.#isAnswered = false;
    void this.check();
  }

  async #move(request: BridgeWindowRequest): Promise<void> {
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

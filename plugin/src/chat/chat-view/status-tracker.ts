import type { OrchestratorEvent, ChatState } from '../../contracts/plugin-contracts.ts';
import type { PendingApproval } from '../approval-cards/types.ts';
import { chatStatus, outcomeAfterEvent, storedOutcome } from './chat-status.ts';
import type { ChatStatus, TurnOutcome } from './chat-status.ts';

/** You are back at a chat whose reply ended while you used another window. */
const SEEN_EVENTS = ['pointerenter', 'pointerdown', 'focusin', 'keydown'] as const;

export type StatusTrackerOptions = {
  root: HTMLElement;
  signal: AbortSignal;
  isBusy: () => boolean;
  isVisible: () => boolean;
  cards: () => readonly PendingApproval[];
  onChange: () => void;
};

/** How one chat stands, and whether you looked at it since its newest reply ended. */
export class StatusTracker {
  readonly #options: StatusTrackerOptions;
  #outcome: TurnOutcome = null;
  /** A chat that is only loaded has nothing new. */
  #isSeen = true;
  /** The status the tab row was last told about. */
  #shown: ChatStatus | null = null;

  constructor(options: StatusTrackerOptions) {
    this.#options = options;
    const { root, signal } = options;
    for (const type of SEEN_EVENTS) root.addEventListener(type, () => this.markSeen(), { signal });
  }

  get status(): ChatStatus | null {
    const { isBusy, cards } = this.#options;
    return chatStatus({ isBusy: isBusy(), cards: cards(), outcome: this.#outcome, isSeen: this.#isSeen });
  }

  /** Tells the tab row, when the status is another one than it shows. */
  report(): void {
    const { status } = this;
    if (status === this.#shown || this.#options.signal.aborted) return;

    this.#shown = status;
    this.#options.onChange();
  }

  receive(event: OrchestratorEvent): void {
    this.#outcome = outcomeAfterEvent(this.#outcome, event);
  }

  /** The chat was read again. Its reply may have ended while events were missed. */
  readStored(state: ChatState): void {
    if (this.#options.isBusy() && !state.busy) this.endTurn();

    this.#outcome = storedOutcome(state);
  }

  /** Seen at once only in view, in a window that you are using. */
  endTurn(): void {
    const { root, isVisible } = this.#options;
    this.#isSeen = isVisible() && root.ownerDocument.hasFocus();
  }

  markSeen(): void {
    this.#isSeen = true;
    this.report();
  }
}

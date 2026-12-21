import { CHAT_VIEW_TEXT } from './chat-view-constants.ts';

/** What fast mode costs, while it was the last thing you turned on. It spends real money, so turning it on says so. */
export class FastNote {
  readonly #tell: (text: string) => HTMLElement;
  #notice: HTMLElement | null = null;

  constructor(tell: (text: string) => HTMLElement) {
    this.#tell = tell;
  }

  show(isOn: boolean, hasCredits: boolean): void {
    this.#notice?.remove();
    this.#notice = isOn
      ? this.#tell(hasCredits ? CHAT_VIEW_TEXT.fastWithCredits : CHAT_VIEW_TEXT.fastWithoutCredits)
      : null;
  }
}

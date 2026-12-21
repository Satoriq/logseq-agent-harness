const LEADING_WHITESPACE = /^\s+/u;

/** Passes a turn's visible reply text to its listener; rounds are separated by a blank line. */
export class ReplyStream {
  readonly #listener: (text: string) => void;
  #hasText = false;

  constructor(listener: (text: string) => void) {
    this.#listener = listener;
  }

  /** The text sink of one round; it drops the blanks a model starts with. */
  round(): (text: string) => void {
    let started = false;

    return (text) => {
      const delta = started ? text : text.replace(LEADING_WHITESPACE, '');
      if (delta === '') return;

      const separator = !started && this.#hasText ? '\n\n' : '';
      started = true;
      this.#hasText = true;
      this.#listener(separator + delta);
    };
  }
}

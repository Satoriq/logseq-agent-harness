import { createElement, setAttributes } from '../../shared/dom/element.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { RUN_TEXT, STEPS_CLASS } from './chat-view-constants.ts';

const LEADING_WHITESPACE = /^\s+/;
/** Codex writes the title of each thought in bold. The text here is plain, so the marks would show. */
const BOLD_MARKS = /\*\*/g;
/** Half of a bold mark. The other half can come with the next words. */
const HALF_MARK = '*';

/**
 * What the model thinks, and what it says between its steps, as plain text: one paragraph for each time.
 */
export class RunThinking {
  readonly #doc: Document;
  readonly #place: (thought: HTMLElement) => void;
  /** The thought that is being written. */
  #thought: HTMLElement | null = null;
  #hasThoughts = false;
  /** Hold trailing whitespace and a possible half mark until more text arrives. */
  #waiting = '';

  /** `place` puts a new thought where it belongs in the run. */
  constructor(doc: Document, place: (thought: HTMLElement) => void) {
    this.#doc = doc;
    this.#place = place;
  }

  get hasThoughts(): boolean {
    return this.#hasThoughts;
  }

  /** False when there was nothing to show. */
  add(text: string): boolean {
    // Some providers send an empty marker before any actual reasoning. It is useful to their
    // stream protocol, but an empty paragraph would look like the task had stalled. Once a thought
    // has started, preserve whitespace-only chunks: a streamed space may be the separator between
    // two otherwise separate text chunks.
    if (this.#thought === null && text.trim() === '') return false;

    this.#append(this.#thought ?? this.#startThought(), text);
    return true;
  }

  /** The next thought starts a paragraph of its own. */
  endPass(): void {
    if (this.#waiting.endsWith(HALF_MARK)) this.#thought?.append(this.#waiting);

    this.#waiting = '';
    this.#thought = null;
  }

  #startThought(): HTMLElement {
    const thought = createElement(this.#doc, 'div', { className: STEPS_CLASS.thought });
    this.#thought = thought;
    this.#hasThoughts = true;
    const group = createElement(this.#doc, 'div', { children: [thought] });
    const toggle = createButton(this.#doc, {
      className: STEPS_CLASS.thoughtToggle,
      label: RUN_TEXT.showMore,
      onClick: () => {
        const expanded = thought.toggleAttribute('data-expanded');
        toggle.textContent = expanded ? RUN_TEXT.showLess : RUN_TEXT.showMore;
        setAttributes(toggle, { 'aria-expanded': String(expanded) });
      },
    });
    toggle.hidden = true;
    setAttributes(toggle, { 'aria-expanded': 'false' });
    group.append(toggle);

    const measure = () => {
      toggle.hidden = !thought.hasAttribute('data-expanded') && thought.scrollHeight <= thought.clientHeight;
    };

    new ResizeObserver(measure).observe(thought);
    this.#place(group);
    return thought;
  }

  #append(thought: HTMLElement, addition: string): void {
    const text = `${this.#waiting}${addition}`.replace(BOLD_MARKS, '');
    const words = text.endsWith(HALF_MARK) ? text.slice(0, -HALF_MARK.length) : text;
    // A trailing blank line would take up a row of the three-line preview.
    const visible = words.trimEnd();
    this.#waiting = text.slice(visible.length);
    const added = thought.hasChildNodes() ? visible : visible.replace(LEADING_WHITESPACE, '');

    if (added) {
      thought.append(added);
      const toggle = thought.nextElementSibling;

      if (toggle?.hasAttribute('hidden') && thought.scrollHeight > thought.clientHeight) {
        setAttributes(toggle, { hidden: null });
      }
    }
  }
}

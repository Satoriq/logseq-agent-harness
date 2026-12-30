import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, DOM_ATTRIBUTE } from '../../shared/dom/element.ts';
import { listen } from '../../shared/dom/events.ts';
import { icon } from '../../shared/icon-library/index.ts';
import { PRIVACY_CARD_CLASS, PRIVACY_CARD_LIMIT, PRIVACY_CARD_TEXT } from './native-privacy-settings-constants.ts';

type AddFieldOptions = {
  className: string;
  placeholder: string;
  label: string;
  /** Called with the typed text on Enter; resolves true when it was saved and the field can be cleared. */
  submit: (text: string) => Promise<boolean> | null;
  signal: AbortSignal;
};

/** A text field that adds what was typed on Enter. */
export function createAddField(doc: Document, options: AddFieldOptions): HTMLInputElement {
  const { className, placeholder, label, submit, signal } = options;
  const input = createElement(doc, 'input', {
    className,
    attributes: {
      [DOM_ATTRIBUTE.placeholder]: placeholder,
      [DOM_ATTRIBUTE.ariaLabel]: label,
      [DOM_ATTRIBUTE.spellcheck]: String(false),
    },
  });

  const submitOnEnter = (event: KeyboardEvent): void => {
    if (event.key !== 'Enter' || event.isComposing) return;

    const saved = submit(input.value);
    if (!saved) return;

    event.preventDefault();
    void saved.then((isSaved) => {
      if (isSaved) input.value = '';
    });
  };

  listen({ target: input, type: 'keydown', listener: submitOnEnter as EventListener, signal });
  return input;
}

/** A row of removable pills followed by a text field that adds one on Enter. */
export class PillList {
  readonly root: HTMLDivElement;
  readonly input: HTMLInputElement;
  readonly #doc: Document;
  readonly #signal: AbortSignal;

  constructor(doc: Document, options: Omit<AddFieldOptions, 'className'>) {
    this.#doc = doc;
    this.#signal = options.signal;
    this.input = createAddField(doc, { ...options, className: PRIVACY_CARD_CLASS.pillInput });
    this.root = createElement(doc, 'div', { className: PRIVACY_CARD_CLASS.pills, children: [this.input] });
    listen({ target: this.root, type: 'click', listener: () => this.input.focus(), signal: this.#signal });
  }

  /** Replaces the pills; the text field stays, so typing is never interrupted. */
  show(values: readonly string[], remove: (value: string) => void): void {
    for (const pill of this.root.querySelectorAll(`.${PRIVACY_CARD_CLASS.pill}`)) pill.remove();
    for (const value of values) this.input.before(this.#createPill(value, () => remove(value)));
  }

  #createPill(text: string, remove: () => void): HTMLSpanElement {
    const removeButton = createButton(this.#doc, {
      className: PRIVACY_CARD_CLASS.pillRemove,
      title: PRIVACY_CARD_TEXT.removePill(text),
      icon: icon(this.#doc, 'close', PRIVACY_CARD_LIMIT.pillIconPx),
      stopsPropagation: true,
      signal: this.#signal,
      onClick: remove,
    });
    return createElement(this.#doc, 'span', { className: PRIVACY_CARD_CLASS.pill, text, children: [removeButton] });
  }
}

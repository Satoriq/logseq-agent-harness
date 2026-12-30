import { createElement, DOM_ATTRIBUTE } from '../../shared/dom/element.ts';

type LiveStatusOptions = { tag: 'div' | 'span'; className: string };

/**
 * A status text that changes many times a second, such as download progress. It lives in one Text node that stays
 * mounted: replacing child nodes would make Logseq's settings page repaint the card.
 */
export class LiveStatus {
  readonly root: HTMLElement;
  readonly #text: Text;

  constructor(doc: Document, { tag, className }: LiveStatusOptions) {
    this.#text = doc.createTextNode('');
    this.root = createElement(doc, tag, {
      className,
      attributes: { [DOM_ATTRIBUTE.role]: 'status', [DOM_ATTRIBUTE.ariaLive]: 'polite' },
      children: [this.#text],
    });
  }

  show(text: string, state: string): void {
    if (this.#text.data !== text) this.#text.data = text;
    if (this.root.dataset.state !== state) this.root.dataset.state = state;
  }
}

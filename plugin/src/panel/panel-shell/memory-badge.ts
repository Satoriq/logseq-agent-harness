import { COUNT_HOOK, COUNT_TITLE } from '../../chat/memory-suggestions/memory-suggestions-constants.ts';
import { createElement } from '../../shared/dom/element.ts';
import { PANEL_TEXT } from './panel-shell-constants.ts';

/** The top bar's button for memory suggestions that wait for an answer. */
export class MemoryBadge {
  readonly root: HTMLButtonElement;

  constructor(doc: Document) {
    this.root = createElement(doc, 'button', {
      hidden: true,
      title: COUNT_TITLE,
      attributes: { type: 'button', [COUNT_HOOK]: '' },
    });
  }

  show(count: number, open: () => void): void {
    this.root.hidden = count === 0;
    this.root.textContent = PANEL_TEXT.memorySuggestions(count);
    this.root.onclick = open;
  }
}

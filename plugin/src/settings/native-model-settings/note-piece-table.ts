import { createElement, DOM_ATTRIBUTE } from '../../shared/dom/element.ts';
import { listen } from '../../shared/dom/events.ts';
import { DEFAULT_NOTE_PIECE_SIZE, NOTE_PIECE_SIZES } from '../plugin-settings-schema/note-piece-settings-constants.ts';
import type { NotePieceSize } from '../plugin-settings-schema/note-piece-settings-constants.ts';
import {
  NOTE_PIECE_CLASS,
  NOTE_PIECE_MEASURED,
  NOTE_PIECE_RADIO_NAME,
  NOTE_PIECE_TEXT,
} from './note-piece-table-constants.ts';

export type NotePieceOptions = {
  current: () => NotePieceSize;
  pick: (size: NotePieceSize) => void;
};

type NotePieceRow = { size: NotePieceSize; root: HTMLTableRowElement; radio: HTMLInputElement };

/** One choice: its size, what it costs and what it finds. */
function createRow(doc: Document, size: NotePieceSize): NotePieceRow {
  const { addedTime, longFirst, otherFirst } = NOTE_PIECE_MEASURED[size];
  const without = NOTE_PIECE_MEASURED[0];
  const radio = createElement(doc, 'input', {
    attributes: { [DOM_ATTRIBUTE.type]: 'radio', name: NOTE_PIECE_RADIO_NAME, value: String(size) },
  });
  const name = `${NOTE_PIECE_TEXT.size(size)}${size === DEFAULT_NOTE_PIECE_SIZE ? NOTE_PIECE_TEXT.recommended : ''}`;
  const label = createElement(doc, 'label', {
    className: NOTE_PIECE_CLASS.choice,
    children: [radio, doc.createTextNode(name)],
  });
  const cells = [
    NOTE_PIECE_TEXT.time(addedTime),
    NOTE_PIECE_TEXT.score(longFirst, without.longFirst),
    NOTE_PIECE_TEXT.score(otherFirst, without.otherFirst),
  ];
  const root = createElement(doc, 'tr', {
    children: [
      createElement(doc, 'th', { attributes: { scope: 'row' }, children: [label] }),
      ...cells.map((text) => createElement(doc, 'td', { text })),
    ],
  });
  return { size, root, radio };
}

/** How finely long notes are cut for search, with what each choice costs and finds. */
export class NotePieceTable {
  readonly root: HTMLElement;
  readonly #options: NotePieceOptions;
  readonly #rows: readonly NotePieceRow[];

  constructor(doc: Document, options: NotePieceOptions, signal: AbortSignal) {
    this.#options = options;
    this.#rows = NOTE_PIECE_SIZES.map((size) => createRow(doc, size));
    const header = createElement(doc, 'tr', {
      children: NOTE_PIECE_TEXT.columns.map((text) => createElement(doc, 'th', { attributes: { scope: 'col' }, text })),
    });
    const table = createElement(doc, 'table', {
      className: NOTE_PIECE_CLASS.table,
      attributes: { [DOM_ATTRIBUTE.ariaLabel]: NOTE_PIECE_TEXT.title },
      children: [
        createElement(doc, 'thead', { children: [header] }),
        createElement(doc, 'tbody', { children: this.#rows.map((row) => row.root) }),
      ],
    });
    this.root = createElement(doc, 'div', {
      className: NOTE_PIECE_CLASS.root,
      children: [
        createElement(doc, 'div', { className: NOTE_PIECE_CLASS.title, text: NOTE_PIECE_TEXT.title }),
        createElement(doc, 'div', { className: NOTE_PIECE_CLASS.hint, text: NOTE_PIECE_TEXT.about }),
        createElement(doc, 'div', { className: NOTE_PIECE_CLASS.scroll, children: [table] }),
        createElement(doc, 'div', { className: NOTE_PIECE_CLASS.hint, text: NOTE_PIECE_TEXT.measured }),
      ],
    });

    for (const { size, radio } of this.#rows) {
      listen({ target: radio, type: 'change', listener: () => this.#pick(size), signal });
    }

    this.#paint(options.current());
  }

  #pick(size: NotePieceSize): void {
    this.#options.pick(size);
    this.#paint(size);
  }

  #paint(current: NotePieceSize): void {
    for (const { size, root, radio } of this.#rows) {
      radio.checked = size === current;
      root.classList.toggle(NOTE_PIECE_CLASS.selected, size === current);
    }
  }
}

import { labels, comparison } from './piece-size-constants.ts';
import { DEFAULT_PIECE_SIZE, PIECE_SIZES, readPieceSize, type PieceSize } from '../../engine/native-rag/note-pieces.ts';
import { createElement } from '../../shared/dom/element.ts';
import { SETTINGS_CLASS } from '../settings-section/settings-section-constants.ts';
import type { NoteSearchOptions } from './types.ts';

const PERCENT = 100;
const BASELINE_SIZE = 600;

function label(size: PieceSize): string {
  return `${size} characters${size === DEFAULT_PIECE_SIZE ? ' (recommended)' : ''}`;
}

function tradeoffs(doc: Document): HTMLElement {
  const baseline = comparison[BASELINE_SIZE][0];
  const headers = [
    'Piece size',
    'Extra time vs. 600',
    'Right note first (long notes)',
    'Right note first (other notes)',
  ];
  const rows = PIECE_SIZES.map((size) => {
    const [time, long, other] = comparison[size];
    const increase = Math.round(((time - baseline) * PERCENT) / (PERCENT + baseline));
    const extraTime = size === BASELINE_SIZE ? '0% (baseline)' : `+${increase}%`;
    return createElement(doc, 'tr', {
      children: [
        createElement(doc, 'th', { text: label(size), attributes: { scope: 'row' } }),
        ...[extraTime, `${long}%`, `${other}%`].map((text) => createElement(doc, 'td', { text })),
      ],
      className: size === DEFAULT_PIECE_SIZE ? 'is-recommended' : '',
    });
  });
  const table = createElement(doc, 'table', {
    children: [
      createElement(doc, 'thead', {
        children: [
          createElement(doc, 'tr', {
            children: headers.map((text) => createElement(doc, 'th', { text, attributes: { scope: 'col' } })),
          }),
        ],
      }),
      createElement(doc, 'tbody', { children: rows }),
    ],
  });
  return createElement(doc, 'details', {
    children: [
      createElement(doc, 'summary', { text: labels.compare }),
      createElement(doc, 'p', {
        className: SETTINGS_CLASS.hint,
        text: labels.details,
      }),
      createElement(doc, 'div', { className: labels.table, children: [table] }),
    ],
  });
}

export function pieceSizeField(doc: Document, options: NoteSearchOptions, signal: AbortSignal) {
  const select = createElement(doc, 'select', {
    className: SETTINGS_CLASS.input,
    children: PIECE_SIZES.map((size) =>
      createElement(doc, 'option', { text: label(size), attributes: { value: size } }),
    ),
  });
  select.value = String(readPieceSize(options.pieceSize));
  select.addEventListener('change', () => options.savePieceSize(readPieceSize(select.value)), { signal });
  const root = createElement(doc, 'div', {
    className: labels.field,
    children: [
      createElement(doc, 'label', {
        children: [createElement(doc, 'span', { className: SETTINGS_CLASS.title, text: labels.title }), select],
      }),
      createElement(doc, 'p', {
        className: SETTINGS_CLASS.hint,
        text: labels.hint,
      }),
      tradeoffs(doc),
    ],
  });
  return { root, select };
}

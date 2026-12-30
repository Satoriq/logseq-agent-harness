import { DEFAULT_PIECE_SIZE, PIECE_SIZES, readPieceSize, type PieceSize } from '../../engine/native-rag/note-pieces.ts';
import { createElement } from '../../shared/dom/element.ts';
import { SETTINGS_CLASS } from '../settings-section/settings-section-constants.ts';
import type { NoteSearchOptions } from './types.ts';

// Estimated extra time over standard indexing, then top-result accuracy for long and other notes (all in %).
const comparison: Record<PieceSize, [number, number, number]> = {
  600: [11, 53, 82],
  400: [12, 60, 82],
  280: [13, 66, 82],
  200: [16, 73, 82],
  140: [22, 76, 81],
};

function label(size: PieceSize): string {
  return `${size} characters${size === DEFAULT_PIECE_SIZE ? ' (recommended)' : ''}`;
}

function tradeoffs(doc: Document): HTMLElement {
  const baseline = comparison[600][0];
  const headers = ['Piece size', 'Extra time vs. 600', 'Right note first (long notes)', 'Right note first (other notes)'];
  const rows = PIECE_SIZES.map((size) => {
    const [time, long, other] = comparison[size];
    const increase = Math.round(((time - baseline) * 100) / (100 + baseline));
    const extraTime = size === 600 ? '0% (baseline)' : `+${increase}%`;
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
      createElement(doc, 'summary', { text: 'Compare indexing time and search accuracy' }),
      createElement(doc, 'p', {
        className: SETTINGS_CLASS.hint,
        text: 'Extra time estimates how much longer indexing takes compared with 600-character pieces. The last two columns show how often the correct note ranked first in test searches. Your results may vary.',
      }),
      createElement(doc, 'div', { className: 'lsai-piece-table', children: [table] }),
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
    className: 'lsai-piece-size',
    children: [
      createElement(doc, 'label', {
        children: [createElement(doc, 'span', { className: SETTINGS_CLASS.title, text: 'RAG piece size' }), select],
      }),
      createElement(doc, 'p', {
        className: SETTINGS_CLASS.hint,
        text: 'Smaller pieces help search find details in long notes but take longer to index. Rebuild the index for each graph to apply a change to existing notes.',
      }),
      tradeoffs(doc),
    ],
  });
  return { root, select };
}

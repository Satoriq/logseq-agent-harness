import { readText } from '../../../../core/src/shared/field-readers.ts';
import { PARAGRAPH_BREAK } from '../provider-constants.ts';
import type { TurnRequest } from '../provider-types.ts';
import type { CodexItem } from './types.ts';

/** How Codex labels a message that says what it is doing. The answer is `final_answer`; older models have no label. */
const NOTE_PHASE = 'commentary';

type TextEvent = 'text.delta' | 'thinking.delta';
type CodexTextOptions = Pick<TurnRequest, 'emit'> & { firstToken: () => void };

// A revised snapshot can replace its prefix. In that case emit the full revision.
export function snapshotDelta(previous: string, current: string): string {
  return current.startsWith(previous) ? current.slice(previous.length) : current;
}

/**
 * What Codex writes: the answer, its notes between the steps, and the summary of its reasoning. The notes go with the
 * thinking, because they are no part of the answer.
 */
export class CodexText {
  readonly #options: CodexTextOptions;
  readonly #items = new Map<string, { type: TextEvent; text: string }>();
  readonly #written = new Set<TextEvent>();
  #notes = '';

  constructor(options: CodexTextOptions) {
    this.#options = options;
  }

  receiveMessage(item: CodexItem): void {
    const isNote = item.phase === NOTE_PHASE;
    const added = this.#receive(item, isNote ? 'thinking.delta' : 'text.delta');
    if (isNote) this.#notes += added;
  }

  receiveReasoning(item: CodexItem): void {
    this.#receive(item, 'thinking.delta');
  }

  /** A turn can end with notes and no answer. The notes are then all it said, so they become the reply. */
  finish(): void {
    if (this.#written.has('text.delta') || this.#notes === '') return;

    this.#emit('text.delta', this.#notes.trimStart());
  }

  /** Items repeat their whole text, so only what is new goes to the panel. Returns that. */
  #receive(item: CodexItem, type: TextEvent): string {
    const id = readText(item.id) ?? type;
    const text = itemText(item);
    if (text === '') return '';

    const known = this.#items.get(id);
    // An item stays what it was at first, even when its label comes late.
    const kind = known?.type ?? type;
    this.#items.set(id, { type: kind, text });
    const added = snapshotDelta(known?.text ?? '', text);
    if (added === '') return '';

    const separator = !known && this.#written.has(kind) ? PARAGRAPH_BREAK : '';
    this.#emit(kind, `${separator}${added}`);
    return `${separator}${added}`;
  }

  #emit(type: TextEvent, text: string): void {
    this.#written.add(type);
    this.#options.firstToken();
    this.#options.emit({ type, text });
  }
}

function itemText({ text, summary }: CodexItem): string {
  if (typeof text === 'string') return text;
  if (typeof summary === 'string') return summary;

  return Array.isArray(summary) ? summary.filter((line) => typeof line === 'string').join('\n') : '';
}

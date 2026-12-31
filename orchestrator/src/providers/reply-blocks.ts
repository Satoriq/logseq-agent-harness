import { PARAGRAPH_BREAK } from './provider-constants.ts';
import type { TurnRequest } from './provider-types.ts';
import { isBeforeAnswer } from './turn-prompt.ts';

const EMPTY_PREVIEW = '';

/**
 * Progress and answers arrive as the same kind of text. Stream the current pass as a
 * transient preview. A tool commits it to activity, and only a successful last pass is a reply.
 */
export class ReplyBlocks {
  readonly #emit: TurnRequest['emit'];
  readonly #visible: boolean;
  #draft = '';
  #startsBlock = false;
  #hasThinking = false;

  constructor({ emit, mode, claudeGoal }: Pick<TurnRequest, 'emit' | 'mode' | 'claudeGoal'>) {
    this.#emit = emit;
    this.#visible = !isBeforeAnswer(mode) && claudeGoal?.report !== 'Final report only';
  }

  startBlock(): void {
    this.#startsBlock = true;
  }

  thinking(text: string): void {
    this.#hasThinking = true;
    this.#emit({ type: 'thinking.delta', text });
  }

  add(chunk: string): void {
    let text = chunk;
    if (!text) return;

    if (this.#startsBlock && this.#draft && !this.#draft.endsWith(PARAGRAPH_BREAK)) {
      text = (this.#draft.endsWith('\n') ? '\n' : PARAGRAPH_BREAK) + text;
    }

    this.#startsBlock = false;
    this.#draft += text;
    if (this.#visible) this.#emit({ type: 'text.preview', text });
  }

  progress(): void {
    const text = this.#take();
    if (this.#visible && text.trim()) this.thinking(this.#hasThinking ? PARAGRAPH_BREAK + text : text);

    this.#hasThinking = false;
  }

  finish(result?: string): void {
    const text = this.#take() || result;
    if (text) this.#emit({ type: 'text.delta', text });
  }

  #take(): string {
    const text = this.#draft;
    this.#draft = '';
    if (this.#visible && text) this.#emit({ type: 'text.preview', text: EMPTY_PREVIEW });

    return text;
  }
}

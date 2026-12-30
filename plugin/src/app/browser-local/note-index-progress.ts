import type { NativeRagBuildProgress } from '../../engine/native-rag.ts';
import type { ModelStatusBoard } from './model-status.ts';

/** The indexes that a build makes, one after the other. */
export type IndexKind = 'notes' | 'chatAnswers' | 'pictures';

const UNIT_NAME: Readonly<Record<IndexKind, string>> = {
  notes: 'chunks',
  chatAnswers: 'pieces of past answers',
  pictures: 'pictures',
};

/** Reports an index run at most once a second, and remembers what it covered. */
export class NoteIndexProgress {
  readonly #status: ModelStatusBoard;
  #pages = 0;
  #chunks = 0;
  /** Stays 0 when no picture had to be looked at. */
  #pictures = 0;
  /** Stays 0 when no saved chat had to be read. */
  #chatAnswers = 0;

  constructor(status: ModelStatusBoard) {
    this.#status = status;
  }

  reset(): void {
    this.#pages = 0;
    this.#chunks = 0;
    this.#pictures = 0;
    this.#chatAnswers = 0;
  }

  summary(): string {
    const pictures = this.#pictures > 0 ? ` · ${this.#pictures} pictures` : '';
    const answers = this.#chatAnswers > 0 ? ` · ${this.#chatAnswers} ${UNIT_NAME.chatAnswers}` : '';
    return `Complete · ${this.#pages} pages scanned · ${this.#chunks} note chunks${answers}${pictures} indexed.`;
  }

  report(progress: NativeRagBuildProgress, kind: IndexKind = 'notes'): void {
    if (progress.phase === 'saving') {
      this.#status.set('rag', {
        state: 'working',
        phase: 'index',
        detail: `Saving local RAG index · ${progress.totalPages} pages checked`,
      });
      return;
    }

    if (kind === 'pictures') this.#pictures = progress.chunks;
    else if (kind === 'chatAnswers') this.#chatAnswers = progress.chunks;
    else {
      this.#pages = progress.totalPages;
      this.#chunks = progress.chunks;
    }

    const reused = progress.reused > 0 ? ` · ${progress.reused} unchanged` : '';
    const pending = progress.chunks - progress.reused;
    const embedding = pending ? ` · ${progress.embedded}/${pending} ${UNIT_NAME[kind]} embedded` : '';
    this.#status.updateProgress('rag', {
      state: 'working',
      phase: 'index',
      detail: `Pages scanned: ${progress.scanned}/${progress.totalPages} · ${progress.pages} indexed${embedding}${reused}. Progress saves automatically.`,
    });
  }
}

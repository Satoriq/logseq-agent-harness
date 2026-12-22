import type { NativeRagBuildProgress } from '../../engine/native-rag.ts';
import type { ModelStatusBoard } from './model-status.ts';

/** The two indexes a search mode can build, one after the other. */
export type IndexKind = 'notes' | 'pictures';

const UNIT_NAME: Readonly<Record<IndexKind, string>> = { notes: 'chunks', pictures: 'pictures' };

/** Reports an index run at most once a second, and remembers what it covered. */
export class NoteIndexProgress {
  readonly #status: ModelStatusBoard;
  #pages = 0;
  #chunks = 0;
  /** Stays 0 when no picture had to be looked at. */
  #pictures = 0;

  constructor(status: ModelStatusBoard) {
    this.#status = status;
  }

  reset(): void {
    this.#pages = 0;
    this.#chunks = 0;
    this.#pictures = 0;
  }

  summary(): string {
    const pictures = this.#pictures > 0 ? ` · ${this.#pictures} pictures` : '';
    return `Complete · ${this.#pages} pages scanned · ${this.#chunks} note chunks${pictures} indexed.`;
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

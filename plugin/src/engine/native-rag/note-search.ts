import type { NativeRag, NativeRagContext, NativeRagResult, NativeRagSearchOptions } from './index.ts';
import { toContext, toRefs, withPictures } from './search-results.ts';

const MAX_PICTURES = 2;

export type NoteSearchOptions = {
  notes: NativeRag;
  /** Only in the search modes that also look at pictures. */
  pictures?: NativeRag | undefined;
  onPictureError?: (error: unknown) => void;
};

/** A graph's note search: its notes index and, in some modes, its picture index behind one set of methods. */
export class NoteSearch {
  readonly #options: NoteSearchOptions;

  constructor(options: NoteSearchOptions) {
    this.#options = options;
  }

  /** One after the other: each needs the GPU for its own model. */
  async rebuild(): Promise<void> {
    await this.#options.notes.rebuild();
    await this.#options.pictures?.rebuild();
  }

  async refresh(blockUuids: readonly string[]): Promise<void> {
    await this.#options.notes.refresh(blockUuids);
    await this.#options.pictures?.refresh(blockUuids);
  }

  /** Loads the saved vectors before the first question needs them. False when nothing was built yet. */
  async open(): Promise<boolean> {
    const [hasNotes] = await Promise.all([this.#options.notes.open(), this.#options.pictures?.open()]);
    return hasNotes;
  }

  isOutdated(): Promise<boolean> {
    return this.#options.notes.isOutdated();
  }

  hasIndex(): Promise<boolean> {
    return this.#options.notes.hasIndex();
  }

  async search(question: string, options: NativeRagSearchOptions = {}): Promise<NativeRagResult[]> {
    const [notes, pictures] = await Promise.all([
      this.#options.notes.search(question, options),
      this.#findPictures(question, options),
    ]);
    return withPictures(notes, pictures);
  }

  async searchRefs(question: string, options: NativeRagSearchOptions): Promise<{ uuid: string; ordinal: number }[]> {
    return toRefs(await this.search(question, options));
  }

  async context(question: string, project?: string): Promise<NativeRagContext> {
    return toContext(await this.search(question, { project }));
  }

  async dispose(): Promise<void> {
    await Promise.all([this.#options.notes.dispose(), this.#options.pictures?.dispose()]);
  }

  /** Pictures are an extra: when they fail, the question still gets its notes. */
  async #findPictures(question: string, options: NativeRagSearchOptions): Promise<NativeRagResult[]> {
    try {
      return (await this.#options.pictures?.search(question, { ...options, limit: MAX_PICTURES })) ?? [];
    } catch (error) {
      this.#options.onPictureError?.(error);
      return [];
    }
  }
}

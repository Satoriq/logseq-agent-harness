import { answersToOffer, DEFAULT_FOUND_PICTURES } from '../../../../core/src/contracts/found-notes.ts';
import type { NativeRag, NativeRagContext, NativeRagResult, NativeRagSearchOptions } from './index.ts';
import { mayFindChats } from './search-options.ts';
import { toContext, toRefs, withPictures } from './search-results.ts';

export type NoteSearchOptions = {
  notes: NativeRag;
  /** Only in the search modes that also look at pictures. */
  pictures?: NativeRag | undefined;
  /** How many pictures one search may add; 0 leaves them out. */
  maxPictures?: () => number;
  onPictureError?: (error: unknown) => void;
  /** The AI's answers in saved chats, searched only when a search asks for past chats. */
  chatAnswers?: NativeRag | undefined;
  onChatError?: (error: unknown) => void;
  /** The id of the page with the saved chats. */
  chatPage?: () => Promise<string | null>;
};

/** A graph's note search: its notes index with those of its pictures and past answers, behind one set of methods. */
export class NoteSearch {
  readonly #options: NoteSearchOptions;
  /** An index from before past chats were searched, or a changed setting: the page with the chats is read again. */
  #mustCheckChats = true;

  constructor(options: NoteSearchOptions) {
    this.#options = options;
  }

  /** One after the other: each needs the GPU for its own model. */
  async rebuild(): Promise<void> {
    await this.#options.notes.rebuild();
    await (this.#mustCheckChats ? this.#checkChats([]) : this.#options.chatAnswers?.rebuild());
    await this.#options.pictures?.rebuild();
  }

  /** The user picked other parts of the saved chats: the next refresh takes that over. */
  recheckPastChats(): void {
    this.#mustCheckChats = true;
  }

  /** Reads the page with the chats again for both indexes, with these changed blocks. */
  async #checkChats(blockUuids: readonly string[]): Promise<void> {
    const { notes, chatAnswers, chatPage } = this.#options;
    this.#mustCheckChats = false;

    try {
      const page = await chatPage?.();
      await notes.refresh(page ? [...blockUuids, page] : blockUuids);
      await chatAnswers?.rebuild();
    } catch (error) {
      this.#mustCheckChats = true;
      throw error;
    }
  }

  async refresh(blockUuids: readonly string[]): Promise<void> {
    const { notes, chatAnswers, pictures } = this.#options;

    if (this.#mustCheckChats) await this.#checkChats(blockUuids);
    else {
      await notes.refresh(blockUuids);
      await chatAnswers?.refresh(blockUuids);
    }

    await pictures?.refresh(blockUuids);
  }

  /** Loads the saved vectors before the first question needs them. False when nothing was built yet. */
  async open(): Promise<boolean> {
    const { notes, pictures, chatAnswers } = this.#options;
    const [hasNotes] = await Promise.all([notes.open(), pictures?.open(), chatAnswers?.open()]);
    return hasNotes;
  }

  isOutdated(): Promise<boolean> {
    return this.#options.notes.isOutdated();
  }

  hasIndex(): Promise<boolean> {
    return this.#options.notes.hasIndex();
  }

  async search(question: string, options: NativeRagSearchOptions = {}): Promise<NativeRagResult[]> {
    const [notes, pictures, chatAnswers] = await Promise.all([
      this.#options.notes.search(question, options),
      this.#findPictures(question, options),
      this.#findChatAnswers(question, options),
    ]);
    return [...withPictures(notes, pictures), ...chatAnswers];
  }

  async searchRefs(question: string, options: NativeRagSearchOptions): Promise<{ uuid: string; ordinal: number }[]> {
    return toRefs(await this.search(question, options));
  }

  async context(question: string, options: NativeRagSearchOptions = {}): Promise<NativeRagContext> {
    return toContext(await this.search(question, options));
  }

  async dispose(): Promise<void> {
    const { notes, pictures, chatAnswers } = this.#options;
    await Promise.all([notes.dispose(), pictures?.dispose(), chatAnswers?.dispose()]);
  }

  /** An extra too. */
  async #findChatAnswers(question: string, options: NativeRagSearchOptions): Promise<NativeRagResult[]> {
    if (!mayFindChats(options, options.project) || options.chatAnswers === 0) return [];

    try {
      // Without a number the Orchestrator asks, and it keeps as many as the user allows.
      const limit = options.chatAnswers ?? answersToOffer(options.limit);
      return (await this.#options.chatAnswers?.search(question, { ...options, limit })) ?? [];
    } catch (error) {
      this.#options.onChatError?.(error);
      return [];
    }
  }

  /** Pictures are an extra: when they fail, the question still gets its notes. */
  async #findPictures(question: string, options: NativeRagSearchOptions): Promise<NativeRagResult[]> {
    const limit = options.pictures ?? this.#options.maxPictures?.() ?? DEFAULT_FOUND_PICTURES;
    if (limit === 0) return [];

    try {
      return (await this.#options.pictures?.search(question, { ...options, limit })) ?? [];
    } catch (error) {
      this.#options.onPictureError?.(error);
      return [];
    }
  }
}

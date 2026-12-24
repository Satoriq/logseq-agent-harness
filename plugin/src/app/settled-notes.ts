import { NATIVE_AI_QUIET_MS } from '../engine/native-ai-automation.ts';

export type SettledNotesOptions<Note> = {
  /** Gets the notes that have been quiet for a while. */
  send: (notes: Note[]) => Promise<void>;
  /** The block being edited, if any. */
  editingBlock: () => Promise<string | null>;
  quietMs?: number;
  onError?: (error: unknown) => void;
};

/** Collects changed notes and passes them on once the user has left them, so a half-written one is never sent. */
export class SettledNotes<Note extends { uuid: string }> {
  readonly #options: SettledNotesOptions<Note>;
  /** By block id, as it was last reported. */
  readonly #waiting = new Map<string, Note>();
  #timer: ReturnType<typeof setTimeout> | undefined;
  #stopped = false;

  constructor(options: SettledNotesOptions<Note>) {
    this.#options = options;
  }

  add(notes: readonly Note[]): void {
    if (this.#stopped) return;

    for (const note of notes) {
      const uuid = note.uuid.toLowerCase();
      this.#waiting.set(uuid, { ...note, uuid });
    }

    if (this.#waiting.size > 0) this.#scheduleSend();
  }

  /** Forgets what is waiting. */
  clear(): void {
    clearTimeout(this.#timer);
    this.#waiting.clear();
  }

  stop(): void {
    this.#stopped = true;
    this.clear();
  }

  #scheduleSend(): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.#sendReadyNotes(), this.#options.quietMs ?? NATIVE_AI_QUIET_MS);
  }

  async #sendReadyNotes(): Promise<void> {
    if (this.#stopped) return;

    const editing = (await this.#options.editingBlock().catch(() => null))?.toLowerCase() ?? null;
    const ready = [...this.#waiting.values()].filter(({ uuid }) => uuid !== editing);
    for (const { uuid } of ready) this.#waiting.delete(uuid);
    if (ready.length > 0) await this.#options.send(ready).catch((error: unknown) => this.#options.onError?.(error));
    if (this.#waiting.size > 0 && !this.#stopped) this.#scheduleSend();
  }
}

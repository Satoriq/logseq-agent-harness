import { NATIVE_AI_QUIET_MS } from '../engine/native-ai-automation.ts';

export type SettledNotesOptions<Note> = {
  /** Gets the notes that have been quiet for a while. */
  send: (notes: Note[]) => Promise<void>;
  /** The block being edited, if any. */
  editingBlock: () => Promise<string | boolean | null>;
  quietMs?: number;
  /** Only @ai may run while its block still has focus. */
  activeDelay?: (note: Note) => number;
  onError?: (error: unknown) => void;
};

/** Jobs wait for focus to leave. Mentions can also run after an editing pause. */
export class SettledNotes<Note extends { uuid: string }> {
  readonly #options: SettledNotesOptions<Note>;
  /** By block id, as it was last reported. */
  readonly #waiting = new Map<string, { note: Note; changed: number }>();
  #timer: ReturnType<typeof setTimeout> | undefined;
  #stopped = false;

  constructor(options: SettledNotesOptions<Note>) {
    this.#options = options;
  }

  add(notes: readonly Note[]): void {
    if (this.#stopped) return;

    for (const note of notes) {
      const uuid = note.uuid.toLowerCase();
      this.#waiting.set(uuid, { note: { ...note, uuid }, changed: Date.now() });
    }

    if (this.#waiting.size > 0) this.#scheduleSend();
  }

  remove(uuid: string): void {
    this.#waiting.delete(uuid.toLowerCase());
  }

  /** Forgets what is waiting. */
  clear(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#waiting.clear();
  }

  stop(): void {
    this.#stopped = true;
    this.clear();
  }

  #scheduleSend(): void {
    if (this.#timer !== undefined) return;

    this.#timer = setTimeout(() => {
      this.#timer = undefined;
      void this.#sendReadyNotes();
    }, this.#options.quietMs ?? NATIVE_AI_QUIET_MS);
  }

  async #sendReadyNotes(): Promise<void> {
    if (this.#stopped) return;

    const editing = await this.#options.editingBlock().catch(() => true);
    if (this.#stopped) return;

    const ready = this.#ready(editing);

    for (const { uuid } of ready) this.#waiting.delete(uuid);
    if (ready.length > 0) await this.#options.send(ready).catch((error: unknown) => this.#options.onError?.(error));
    if (this.#waiting.size > 0 && !this.#stopped) this.#scheduleSend();
  }
  #ready(editing: string | boolean | null) {
    const active = typeof editing === 'string' ? editing.toLowerCase() : editing;
    const ready: Note[] = [];

    for (const { note, changed } of this.#waiting.values()) {
      const delay = active === note.uuid ? (this.#options.activeDelay?.(note) ?? Infinity) : 0;
      if (active !== true && Date.now() - changed >= delay) ready.push(note);
    }

    return ready;
  }
}

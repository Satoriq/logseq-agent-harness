import { mentionDelay, NATIVE_AI_MENTION_RE } from '../engine/native-ai-automation.ts';
import { SettledNotes } from './settled-notes.ts';
import type { SettledNotesOptions } from './settled-notes.ts';

const MAX_SENT = 200;

type AiMention = { uuid: string; text: string };

/** `send` syncs the privacy lists first. The text is for the panel's own note search. */
export type OrchestratorAiRelayOptions = SettledNotesOptions<AiMention> & {
  checkEdits?: (ids: string[]) => Promise<unknown>;
  editingText?: () => Promise<string>;
  readText?: (uuid: string) => Promise<string>;
};

/**
 * @ai through an Orchestrator model (Claude, Codex, Ollama…): the panel tells the
 * Orchestrator which blocks mention @ai, by id only, and the Orchestrator reads them
 * itself through its own privacy filter (so a note only local models may
 * read gets no cloud answer). A focused block waits for a pause in typing.
 */
export class OrchestratorAiRelay {
  readonly #sent = new Set<string>();
  readonly #options: OrchestratorAiRelayOptions;
  readonly #notes: SettledNotes<AiMention>;

  constructor(options: OrchestratorAiRelayOptions) {
    this.#options = options;
    this.#notes = new SettledNotes({
      quietMs: 50,
      activeDelay: ({ text }) => mentionDelay(text),
      ...options,
      send: async (notes) => {
        const ready: AiMention[] = [];

        for (const note of notes) {
          const text = note.text || (await options.readText?.(note.uuid).catch(() => ''));
          if (!text || !NATIVE_AI_MENTION_RE.test(text)) continue;

          if (options.editingText && (await options.editingBlock()) === note.uuid) {
            const live = await options.editingText();
            if (live !== text) continue;
          }

          ready.push({ uuid: note.uuid, text });
        }

        if (!ready.length) return;

        this.#remember(ready);

        await options.send(ready);
      },
    });
  }

  /** Some Logseq change events only include the id. Resolve those after editing ends. */
  noteChanged(blocks: readonly { uuid?: unknown; text?: unknown }[]): void {
    const pending: AiMention[] = [];
    const edits: string[] = [];

    for (const { uuid, text } of blocks) {
      if (typeof uuid !== 'string' || !uuid) continue;
      if (this.#sent.has(uuid.toLowerCase())) edits.push(uuid.toLowerCase());

      if (typeof text === 'string' && text && !NATIVE_AI_MENTION_RE.test(text)) {
        this.#notes.remove(uuid);
        continue;
      }

      pending.push({ uuid, text: typeof text === 'string' ? text : '' });
    }

    this.#checkEdits(edits);
    if (pending.length) this.#notes.add(pending);
  }

  #trimSent() {
    if (this.#sent.size <= MAX_SENT) return;

    const oldest = this.#sent.values().next().value;
    if (oldest !== undefined) this.#sent.delete(oldest);
  }
  clear(): void {
    this.#sent.clear();
    this.#notes.clear();
  }

  stop(): void {
    this.#notes.stop();
  }
  #remember(ready: AiMention[]) {
    for (const { uuid } of ready) {
      this.#sent.delete(uuid);
      this.#sent.add(uuid);
      this.#trimSent();
    }
  }
  #checkEdits(edits: string[]) {
    if (edits.length) void this.#options.checkEdits?.(edits).catch((error) => this.#options.onError?.(error));
  }
}

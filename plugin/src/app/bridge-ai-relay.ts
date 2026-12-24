import { NATIVE_AI_MENTION_RE } from '../engine/native-ai-automation.ts';
import { SettledNotes } from './settled-notes.ts';
import type { SettledNotesOptions } from './settled-notes.ts';

type AiMention = { uuid: string; text: string };

/** `send` syncs the privacy lists first. The text is for the panel's own note search. */
export type BridgeAiRelayOptions = SettledNotesOptions<AiMention>;

/**
 * @ai through a Bridge model (Claude, Codex, Ollama…): the panel tells the
 * Bridge which blocks mention @ai, by id only, and the Bridge reads them
 * itself through its own privacy filter (so a note only local models may
 * read gets no cloud answer). A block you are still typing in waits, so a
 * half-written question is never sent.
 */
export class BridgeAiRelay {
  readonly #notes: SettledNotes<AiMention>;

  constructor(options: BridgeAiRelayOptions) {
    this.#notes = new SettledNotes(options);
  }

  /** Changed blocks with their text; only those mentioning @ai are kept. */
  noteChanged(blocks: readonly { uuid?: unknown; text?: unknown }[]): void {
    this.#notes.add(blocks.filter(isAiMention));
  }

  stop(): void {
    this.#notes.stop();
  }
}

function isAiMention(block: { uuid?: unknown; text?: unknown }): block is AiMention {
  const { uuid, text } = block;
  return typeof uuid === 'string' && uuid !== '' && typeof text === 'string' && NATIVE_AI_MENTION_RE.test(text);
}

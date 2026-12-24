import type { ContextItem } from '../../chats/chat-store/index.ts';
import type { TurnInfo } from '../../providers/provider-types.ts';
import { isBeforeAnswer, recipientKey } from '../../providers/turn-prompt.ts';
import { deleteOldest } from '../../shared/map-utils.ts';
import { WITHHELD_NOTE_NAME, WITHHELD_NOTES_TEXT } from './withheld-notes-constants.ts';

const MAX_RECIPIENTS = 160;

function withheldNotice(notes: readonly ContextItem[], { locality }: TurnInfo): string {
  const names = new Set(notes.map(({ source = 'pin' }) => WITHHELD_NOTE_NAME[source]));
  return WITHHELD_NOTES_TEXT.notice(names, locality);
}

/**
 * Tells the user when their privacy settings keep attached notes from the model, which itself never learns of it.
 * They read it once, and again when another note is left out or the same one is after it was sent in between.
 */
export class WithheldNotes {
  readonly #lastByRecipient = new Map<string, ReadonlySet<string>>();

  report(notes: readonly ContextItem[], turn: TurnInfo): void {
    // The agent that answers gets the same notes and reports them.
    if (isBeforeAnswer(turn.mode)) return;

    const key = recipientKey(turn);
    const last = this.#lastByRecipient.get(key);
    const hasNew = notes.some(({ uuid }) => !last?.has(uuid));
    if (hasNew || (turn.preview && notes.length > 0)) turn.notice?.(withheldNotice(notes, turn));
    if (!turn.preview) this.#remember(key, notes);
  }

  #remember(key: string, notes: readonly ContextItem[]): void {
    this.#lastByRecipient.delete(key);
    if (notes.length === 0) return;

    if (this.#lastByRecipient.size >= MAX_RECIPIENTS) deleteOldest(this.#lastByRecipient);

    this.#lastByRecipient.set(key, new Set(notes.map(({ uuid }) => uuid)));
  }
}

import type { ChatView } from '../../../plugin/src/chat/chat-view/index.ts';
import type { CombinationPress } from '../shared/helper-api.ts';

export type CombinationChat = Pick<ChatView, 'tab' | 'busy' | 'draft' | 'isDictating' | 'toggleMicrophone' | 'send'>;

export type ShortcutCombinationOptions = {
  /** The chat where the mic is on; otherwise the focused one. */
  chat: () => CombinationChat | null;
  hide: () => void;
};

/** What was in the message box before the dictated text. */
type DraftBefore = { tabId: string; text: string };

/** One press at work and one waiting. More are impatience, and would send or hide by surprise. */
const MAX_OPEN_PRESSES = 2;

function draftText(chat: CombinationChat): string {
  return chat.draft?.text ?? '';
}

/**
 * One shortcut for a whole voice message. With the window open, each press does the next step: mic on, mic off,
 * send. A further press while waiting for the reply hides a window opened by the shortcut.
 * Only send when dictation changed the draft.
 */
export class ShortcutCombination {
  readonly #options: ShortcutCombinationOptions;
  #before: DraftBefore | null = null;
  #sentTabId: string | null = null;
  #openPresses = 0;
  #lastPress: Promise<void> = Promise.resolve();

  constructor(options: ShortcutCombinationOptions) {
    this.#options = options;
  }

  /** The window was shown again: the next press is for a new message, not for hiding. */
  restart(): void {
    this.#sentTabId = null;
  }

  /** A press during a step waits for it: pressed while the speech becomes text, it sends that text. */
  async press({ wasHidden }: CombinationPress, prepare: () => Promise<void>): Promise<void> {
    if (this.#openPresses >= MAX_OPEN_PRESSES) return;

    this.#openPresses += 1;
    const step = this.#lastPress.then(prepare).then(() => this.#continue(wasHidden));
    this.#lastPress = step.catch(() => undefined);

    try {
      await step;
    } finally {
      this.#openPresses -= 1;
    }
  }

  async #continue(wasHidden: boolean): Promise<void> {
    const chat = this.#options.chat();
    if (!chat) return;

    const waiting = this.#sentTabId === chat.tab.id && chat.busy;
    this.#sentTabId = null;
    if (wasHidden && !chat.isDictating && waiting) return this.#options.hide();
    if (!chat.isDictating && this.#hasDictatedText(chat)) return this.#send(chat);

    this.#before = { tabId: chat.tab.id, text: draftText(chat) };
    await chat.toggleMicrophone();
  }

  #hasDictatedText(chat: CombinationChat): boolean {
    const text = draftText(chat);
    return text !== '' && this.#before?.tabId === chat.tab.id && this.#before.text !== text;
  }

  /** A message that could not go stays in the box, and the next press tries it again. */
  async #send(chat: CombinationChat): Promise<void> {
    await chat.send();
    if (chat.draft !== null) return;

    this.#before = null;
    this.#sentTabId = chat.busy ? chat.tab.id : null;
  }
}

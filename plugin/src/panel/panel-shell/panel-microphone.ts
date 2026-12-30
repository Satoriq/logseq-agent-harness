import type { ChatView } from '../../chat/chat-view/index.ts';

type OpenChats = { views: readonly ChatView[]; focusedView: ChatView | null };

/** Voice input for whoever controls the panel from outside, such as the app's shortcut. */
export class PanelMicrophone {
  readonly #chats: () => OpenChats;

  constructor(chats: () => OpenChats) {
    this.#chats = chats;
  }

  get isOn(): boolean {
    return this.#chats().views.some((view) => view.isDictating);
  }

  /** The chat where the mic is on; otherwise the focused one. */
  get chat(): ChatView | null {
    const { views, focusedView } = this.#chats();
    return views.find((view) => view.isDictating) ?? focusedView;
  }

  /** Stops the mic in the chat where it is on; otherwise turns it on in the focused chat. */
  async toggle(): Promise<void> {
    await this.chat?.toggleMicrophone();
  }
}

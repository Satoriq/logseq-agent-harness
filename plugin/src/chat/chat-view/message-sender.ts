import { MEMORY_REVIEW_COMMAND } from '../../../../core/src/contracts/chat-records.ts';
import type { ChatMeta } from '../../contracts/plugin-contracts.ts';
import type { BridgeClient } from '../../transport/bridge-client/index.ts';
import type { ContextChips } from '../context-chips/index.ts';
import { BridgeError } from '../../transport/bridge-client/bridge-error.ts';
import type { ModelControls } from '../model-controls/index.ts';
import type { ChatFeed } from './chat-feed.ts';
import type { ChatStream } from './chat-stream.ts';
import { CHAT_VIEW_TEXT } from './chat-view-constants.ts';
import type { Composer, Draft } from './composer.ts';
import { hasImage, newChatTitle, queuedTurn, sendInput } from './outgoing-message.ts';
import { previewDraft } from './prompt-dialog.ts';

const STEERING = /^\/steer(?:\s+|$)/u;
export type MessageSenderOptions = {
  bridge: BridgeClient | null;
  isBrowserLocal: boolean;
  controls: ModelControls;
  contextChips: ContextChips;
  composer: Composer;
  feed: ChatFeed;
  stream: ChatStream;
  chatId: () => string | null;
  isBusy: () => boolean;
  setBusy: (isBusy: boolean) => void;
  onChatCreated: (chat: ChatMeta) => void;
};

/** Sends what is in the box: starts a chat for it when there is none, or queues it behind a running reply. */
export class MessageSender {
  readonly #options: MessageSenderOptions;

  constructor(options: MessageSenderOptions) {
    this.#options = options;
  }

  async reviewMemory(): Promise<void> {
    const { bridge, controls, feed, isBusy, setBusy, stream, chatId } = this.#options;
    if (!bridge || !controls.modelId || isBusy() || !chatId()) return;

    setBusy(true);

    try {
      await stream.duringSend(() => this.#deliver(bridge, { text: MEMORY_REVIEW_COMMAND, attachments: [] }, 'review'));
    } catch (error) {
      setBusy(false);
      feed.transcript.addError(CHAT_VIEW_TEXT.sendFailed((error as Error).message));
    }
  }
  /** Shows what the message in the box would give the model, in a window over `root`. */
  async preview(root: HTMLElement): Promise<void> {
    const { bridge, composer, contextChips, controls, chatId, feed, isBrowserLocal, isBusy } = this.#options;
    if (!bridge || isBusy() || !composer.isReady) return;

    await previewDraft(root, composer, async (draft) => {
      const items = isBrowserLocal ? [] : await contextChips.items();
      const { questions: earlier } = feed.transcript;
      return bridge.preview(chatId(), sendInput({ ...draft, scope: contextChips.scope, earlier }, controls, items));
    });
  }

  #ready() {
    return this.#options.controls.modelId && this.#options.composer.isReady;
  }
  async send(): Promise<void> {
    const { bridge, composer, feed, isBusy, setBusy } = this.#options;
    if (!bridge || !this.#ready()) return;

    const { draft } = composer;
    if (!this.#acceptsFiles(draft)) return;

    const prepared = await composer.prepareDraft(draft);
    if (!prepared) return;

    const isQueued = isBusy();
    if (!isQueued) setBusy(true);

    try {
      if (isQueued) await this.#deliver(bridge, prepared, true);
      else await this.#options.stream.duringSend(() => this.#deliver(bridge, prepared, false));
    } catch (error) {
      if (!isQueued) setBusy(false);

      composer.restore(draft);
      const message = CHAT_VIEW_TEXT.sendFailed((error as Error).message);
      feed.alert(message, {
        source: 'send',
        error,
        inputCharacters: draft.text.length,
        attachments: draft.attachments.length,
        status: error instanceof BridgeError ? error.status : undefined,
      });
      feed.transcript.addError(message);
      feed.transcript.scrollToEnd();
    }
  }

  /** False, with the reason under the box, when the chosen model can't see an attached image. */
  #acceptsFiles({ attachments }: Draft): boolean {
    const { composer, controls } = this.#options;
    const { provider } = controls;
    if (!hasImage(attachments) || provider?.imageInput === true) return true;

    composer.explain(CHAT_VIEW_TEXT.imagesUnsupported(provider?.label ?? CHAT_VIEW_TEXT.unknownProvider));
    return false;
  }

  #isSteering(draft: Draft) {
    const { isBrowserLocal, controls } = this.#options;
    return !isBrowserLocal && controls.providerId === 'codex' && STEERING.test(draft.text);
  }
  async #steer(bridge: BridgeClient, draft: Draft, isQueued: boolean) {
    const { feed, composer } = this.#options;
    const id = this.#options.chatId(),
      turnId = feed.currentTurnId;
    const text = draft.text.replace(STEERING, '').trim();

    if (!isQueued || !id || !turnId || !text || draft.attachments.length || draft.skills?.length) {
      throw new Error('Use /steer followed by text only during a running Codex reply.');
    }

    composer.clear();
    await bridge.steer(id, turnId, text);
    feed.transcript.addUser({ ...draft, text, ts: Date.now(), isFresh: true });
    feed.transcript.scrollToEnd();
  }
  #takeContext(review: boolean) {
    const { contextChips } = this.#options;
    if (review || this.#options.isBrowserLocal) return { items: [], restoreText: undefined };

    return { items: contextChips.items(), restoreText: contextChips.takeText() };
  }
  async #deliver(bridge: BridgeClient, draft: Draft, delivery: boolean | 'review'): Promise<void> {
    const isQueued = delivery === true;
    const review = delivery === 'review';
    const { composer, controls, feed, stream } = this.#options;

    if (this.#isSteering(draft)) {
      return this.#steer(bridge, draft, isQueued);
    }

    const scope = review ? undefined : this.#options.contextChips.scope;
    const message = sendInput({ ...draft, scope, earlier: feed.transcript.questions }, controls, []);
    const chatId = this.#options.chatId() ?? (await this.#createChat(bridge, draft));
    // Resolved at send time, so a page opened or closed after the popover was shown is accurate.
    // The browser engine's tools make their own policy-checked reads, so it gets no implicit context.
    if (review) Object.assign(message, { retrieved: [], kraken: false, planner: undefined });

    const { items: pendingItems, restoreText } = this.#takeContext(review);
    const contextItems = await pendingItems;

    // A queued request is not in the transcript until it starts, so don't draw it as if the
    // model had already received it. The queue list below the transcript makes that explicit.
    let rollback: (() => void) | undefined;

    if (!isQueued) {
      const { transcript } = feed;
      const user = transcript.addUser({ ...draft, text: message.text, ts: Date.now(), isFresh: true });
      rollback = feed.startRun(user);
      transcript.scrollToEnd();
    }

    if (!review) composer.clear();

    controls.saveChoicesToTab();
    message.context = { items: contextItems };
    const started = await bridge.send(chatId, message).catch((error: unknown) => {
      restoreText?.();
      rollback?.();
      throw error;
    });
    if (!review) controls.clearOneTimeChoices();

    if (started.queued) {
      feed.queue.add(queuedTurn(started.turnId, message), started.queuePosition);
      return;
    }

    composer.project.markSent(message.project);
    // The prior reply happened to finish while this request was on its way. Reloading puts the
    // now-started user message before the stream instead of leaving the transcript out of order.
    if (isQueued) void stream.load();
  }

  async #createChat(bridge: BridgeClient, draft: Draft): Promise<string> {
    const { feed, stream, onChatCreated } = this.#options;
    const chat = await bridge.createChat(newChatTitle(draft));
    onChatCreated(chat);
    feed.transcript.clear();
    stream.follow(bridge, chat.id, 0);
    return chat.id;
  }
}

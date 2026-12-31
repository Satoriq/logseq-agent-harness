import { chatCommand, supportsChatCommands } from '../../../../core/src/contracts/chat-commands.ts';
import { isOlderVersion } from '../../../../core/src/contracts/orchestrator-version.ts';
import { MEMORY_REVIEW_COMMAND } from '../../../../core/src/contracts/chat-records.ts';
import type { ChatMeta } from '../../contracts/plugin-contracts.ts';
import type { OrchestratorClient } from '../../transport/orchestrator-client/index.ts';
import type { ContextChips } from '../context-chips/index.ts';
import { OrchestratorError } from '../../transport/orchestrator-client/orchestrator-error.ts';
import type { ModelControls } from '../model-controls/index.ts';
import type { ChatFeed } from './chat-feed.ts';
import type { ChatStream } from './chat-stream.ts';
import { CHAT_VIEW_TEXT } from './chat-view-constants.ts';
import type { Composer, Draft } from './composer.ts';
import { hasImage, newChatTitle, queuedTurn, sendInput } from './outgoing-message.ts';
import { previewDraft } from './prompt-dialog.ts';

const STEERING = /^\/steer(?:\s+|$)/u;
export type MessageSenderOptions = {
  orchestrator: OrchestratorClient | null;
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

  /** Shows what the message in the box would give the model, in a window over `root`. */
  async preview(root: HTMLElement): Promise<void> {
    const { orchestrator, composer, contextChips, controls, chatId, isBrowserLocal, isBusy } = this.#options;
    if (!orchestrator || isBusy() || !composer.isReady) return;

    await previewDraft(root, composer, async (draft) => {
      const items = isBrowserLocal ? [] : await contextChips.items();
      return orchestrator.preview(chatId(), sendInput({ ...draft, scope: contextChips.scope }, controls, items));
    });
  }

  #ready() {
    return this.#options.controls.modelId && this.#options.composer.isReady;
  }
  async send(): Promise<void> {
    const { orchestrator, composer, feed, isBusy, setBusy } = this.#options;
    if (!orchestrator || !this.#ready()) return;

    const { draft } = composer;
    if (!this.#acceptsFiles(draft)) return;

    const prepared = await composer.prepareDraft(draft);
    if (!prepared) return;

    const isQueued = isBusy();
    if (!isQueued) setBusy(true);

    try {
      if (isQueued) await this.#deliver(orchestrator, prepared, true);
      else await this.#options.stream.duringSend(() => this.#deliver(orchestrator, prepared, false));
    } catch (error) {
      if (!isQueued) setBusy(false);

      composer.restore(draft);
      const message = CHAT_VIEW_TEXT.sendFailed((error as Error).message);
      feed.alert(message, {
        source: 'send',
        isError: true,
        error,
        inputCharacters: draft.text.length,
        attachments: draft.attachments.length,
        status: error instanceof OrchestratorError ? error.status : undefined,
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
  async #steer(orchestrator: OrchestratorClient, draft: Draft, isQueued: boolean) {
    const { feed, composer } = this.#options;
    const id = this.#options.chatId(),
      turnId = feed.currentTurnId;
    const text = draft.text.replace(STEERING, '').trim();

    if (!isQueued || !id || !turnId || !text || draft.attachments.length || draft.skills?.length) {
      throw new Error('Use /steer followed by text only during a running Codex reply.');
    }

    composer.clear();
    await orchestrator.steer(id, turnId, text);
    feed.transcript.addUser({ ...draft, text, ts: Date.now(), isFresh: true });
    feed.transcript.scrollToEnd();
  }
  #takeContext(review: boolean) {
    const { contextChips } = this.#options;
    if (review || this.#options.isBrowserLocal) return { items: [], restoreText: undefined };

    return { items: contextChips.items(), restoreText: contextChips.takeText() };
  }
  async #deliver(orchestrator: OrchestratorClient, draft: Draft, isQueued: boolean): Promise<void> {
    const review = draft.text === MEMORY_REVIEW_COMMAND && draft.attachments.length === 0;
    const { composer, controls, feed, stream } = this.#options;

    if (this.#isSteering(draft)) {
      return this.#steer(orchestrator, draft, isQueued);
    }

    await checkCommand(orchestrator, controls.providerId, draft.text);
    controls.keepSearch();
    const message = sendInput({ ...draft, scope: review ? undefined : this.#options.contextChips.scope }, controls, []);
    const chatId = this.#options.chatId() ?? (await this.#createChat(orchestrator, draft));
    // Resolved at send time, so a page opened or closed after the popover was shown is accurate.
    // The browser engine's tools make their own policy-checked reads, so it gets no implicit context.
    if (review) Object.assign(message, { retrieved: [], continueMode: undefined, planner: undefined });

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

    composer.clear();

    controls.saveChoicesToTab();
    message.context = { items: contextItems };
    const started = await orchestrator.send(chatId, message).catch((error: unknown) => {
      restoreText?.();
      rollback?.();
      throw error;
    });

    if (started.queued) {
      feed.queue.add(queuedTurn(started.turnId, message), started.queuePosition);
      return;
    }

    composer.project.markSent(message.project);
    // The prior reply happened to finish while this request was on its way. Reloading puts the
    // now-started user message before the stream instead of leaving the transcript out of order.
    if (isQueued) void stream.load();
  }

  async #createChat(orchestrator: OrchestratorClient, draft: Draft): Promise<string> {
    const { feed, stream, onChatCreated } = this.#options;
    const chat = await orchestrator.createChat(newChatTitle(draft));
    onChatCreated(chat);
    feed.transcript.clear();
    stream.follow(orchestrator, chat.id, 0);
    return chat.id;
  }
}

async function checkCommand(orchestrator: OrchestratorClient, provider: string, text: string) {
  if (chatCommand(text)) {
    if (!supportsChatCommands(provider)) throw new Error('Choose Codex or Claude for this command.');

    const { version } = await orchestrator.health();

    if (!version || isOlderVersion(version, '0.28.194')) {
      throw new Error('Update and restart the Orchestrator to use /plan and /goal.');
    }
  }
}

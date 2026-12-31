import type { ImagePreferences } from '../../shared/markdown-renderer/types.ts';
import { showPrompt } from './prompt-dialog.ts';
import type { ApprovalView } from '../../../../core/src/contracts/approval.ts';
import { recordWarning, type WarningContext } from '../../shared/warning-log/index.ts';
import { isMutedNotice, showLimitPopup } from './limit-popup.ts';
import { isLimitAction, UNDONE_DETAIL } from '../../../../core/src/contracts/approval.ts';
import { ORCHESTRATOR_EVENT } from '../../../../core/src/contracts/orchestrator-events.ts';
import type { OrchestratorEventOf } from '../../../../core/src/contracts/orchestrator-events.ts';
import type {
  ApiTimeoutWarning,
  OrchestratorEvent,
  ChatMeta,
  ChatState,
  ProviderInfo,
} from '../../contracts/plugin-contracts.ts';
import { ChangeCards } from '../approval-cards/index.ts';
import type { ContextChips } from '../context-chips/index.ts';
import type { ModelControls } from '../model-controls/index.ts';
import { QueueView } from '../queue-view/index.ts';
import { needsReview } from '../approval-cards/approval-card-view.ts';
import { createActivitySettingsButton } from './activity-settings.ts';
import { replyModelLabel } from './answer-view.ts';
import { journalSuggestion } from './chat-suggestions.ts';
import { CHAT_VIEW_TEXT, RUN_TEXT } from './chat-view-constants.ts';
import { handleEvent, isPanelCommand, runEventHandlers } from './event-handlers.ts';
import type { EventHandlers } from './event-handlers.ts';
import { abandonedApprovals, historyItems } from './history-items.ts';
import type { PinReply } from './pin-reply.ts';
import { RunView } from './run-view.ts';
import { Transcript } from './transcript.ts';
import type { ViewServices, ViewCallbacks } from './types.ts';

const SAVE_CHAT_TOOL = 'save_chat';

export type ChatFeedOptions = {
  dependencies: Pick<ViewServices, 'doc' | 'editor' | 'orchestrator' | 'prefs' | 'providers'> &
    Pick<ViewCallbacks, 'onUsage' | 'onActivityPrefs'>;
  controls: ModelControls;
  contextChips: ContextChips;
  isBrowserLocal: boolean;
  chatId: () => ChatMeta['id'] | null;
  /** A suggestion of the empty chat was picked. */
  onSuggestion: (prompt: string) => void;
  /** Start a new chat from this stored reply. Never rejects. */
  onBranch: (replyId: string) => Promise<void>;
  /** Absent for an engine that keeps no pinned answers. */
  onPin: PinReply | undefined;
  onBusyChange: (isBusy: boolean) => void;
  /** A card started or stopped waiting for you. */
  onWaitingChange: () => void;
  onTurnEnd: () => void;
};

/** What a chat shows, drawn from its stored messages and from the events of the reply that runs. */
export class ChatFeed {
  readonly transcript: Transcript;
  readonly queue: QueueView;
  readonly changes: ChangeCards;
  readonly #options: ChatFeedOptions;
  readonly #handlers: EventHandlers;
  #run: RunView | null = null;
  /** Saved events are drawn the same way as live ones, but nothing scrolls meanwhile. */
  #isReplaying = false;
  /** The run whose context popover opened last: only one is open at a time. */
  #contextRun: RunView | null = null;

  constructor(options: ChatFeedOptions) {
    const { doc, editor, orchestrator } = options.dependencies;
    this.#options = options;
    this.transcript = new Transcript({
      doc,
      editor,
      imagePreferences: () => this.#imagePreferences(),
      modelLabel: (provider, model) => this.#modelLabel(provider, model),
      onSuggestion: options.onSuggestion,
      onBranch: options.onBranch,
      onPin: options.onPin,
    });
    this.queue = new QueueView(doc);
    this.changes = new ChangeCards({
      doc,
      orchestrator: () => orchestrator,
      onChange: () => {
        if (!this.#isReplaying) this.transcript.scrollToEnd();
      },
      onPendingChange: () => {
        // Saved cards come and go while a chat is drawn again.
        if (!this.#isReplaying) options.onWaitingChange();

        this.#run?.paintStatus();
      },
    });
    this.#handlers = this.#createHandlers();
  }

  alert(message: string, context: WarningContext): void {
    if (this.#isReplaying) return;

    const { providerId, modelId, effortLevel } = this.#options.controls;
    showLimitPopup(this.#options.dependencies.doc, message, {
      force: context.source !== 'chat',
      context: {
        ...context,
        provider: providerId,
        model: modelId,
        effort: effortLevel,
        contextWindowTokens: this.#options.controls.modelInfo?.contextWindowTokens,
      },
    });
  }

  /** Draws one event, and follows it when the newest text was in view. */
  draw(event: OrchestratorEvent): void {
    const isFollowing = this.transcript.isNearBottom;

    // A change card is the next visible thing after its tool actions.
    if (event.type === ORCHESTRATOR_EVENT.approvalRequest) {
      this.#run?.steps.fold();
      this.#logQuestion(event.data);
    }

    if (this.changes.onEvent(event, () => this.#cardSlot(event), this.#isReplaying ? 'history' : 'live')) {
      const isAnswer = event.type === ORCHESTRATOR_EVENT.approvalResolved && event.data.detail !== UNDONE_DETAIL;
      if (isAnswer) this.#run?.setWord(RUN_TEXT.working);
    } else handleEvent(this.#handlers, event);

    if (!this.#isReplaying) this.transcript.settleScroll(isFollowing);
  }

  #logQuestion(view: ApprovalView): void {
    if (this.#isReplaying || !isLimitAction(view.tool) || view.body.kind !== 'text') return;

    const { providerId, modelId } = this.#options.controls;
    recordWarning(view.body.text, {
      source: 'limit-question',
      turnId: view.turnId,
      provider: providerId,
      model: modelId,
    });
  }
  /** Draws a stored chat in place of what is here. */
  show(state: ChatState): void {
    this.transcript.clear();
    this.changes.clear();
    this.queue.replace(state.queue ?? []);
    this.#replay(state);
    if (!state.busy) this.#settleHistory(state);

    if (this.transcript.isBlank && !state.busy) this.showSuggestions();
    if (state.busy) this.#resumeRun(state);

    for (const approval of state.approvals ?? []) {
      this.changes.show(approval, this.#run?.slot ?? this.transcript.log);
    }

    this.transcript.scrollToEnd();
  }

  /** A chat that hasn't started. */
  showBlank(): void {
    this.showSuggestions();
    this.changes.clear();
    this.queue.replace([]);
  }

  showSuggestions(): void {
    const { contextChips, isBrowserLocal } = this.#options;
    this.transcript.showSuggestions(contextChips.page?.title, journalSuggestion(contextChips.page, isBrowserLocal));
  }

  /** Your message was sent: the work on it shows at once, before the engine says anything. */
  get currentTurnId() {
    return this.#run?.turnId;
  }
  startRun(user: HTMLElement): () => void {
    const { providerId, modelId } = this.#options.controls;
    const run = this.#runOf(undefined);
    run.begin(this.#modelLabel(providerId, modelId));
    run.setWord(this.#isLocalModel() ? RUN_TEXT.localModelPreparing : RUN_TEXT.startingTask);

    return () => {
      // A stream event may have confirmed the turn before the HTTP request failed.
      if (this.#run !== run || !run.awaitingStart) return;

      this.releaseRun();
      user.remove();
      run.root.remove();
      run.answer.root.remove();
    };
  }

  /** The stream stopped: what is drawn stays, but nothing follows the run any more. */
  releaseRun(): void {
    this.#run?.destroy();
    this.#run = null;
  }

  refreshActivity(): void {
    this.#run?.refreshActivity();
  }

  destroy(): void {
    this.transcript.destroy();
    this.queue.destroy();
    this.#contextRun?.context.close();
    this.releaseRun();
    this.changes.clear();
  }

  /** It is history, not a fresh stream: it asks the panel for nothing. */
  #replay(state: ChatState): void {
    this.#isReplaying = true;
    const { log } = this.transcript;
    log.dataset.replaying = 'true';

    try {
      for (const item of historyItems(state)) {
        if (item.kind === 'message') this.transcript.addStored(item.message, item.previous);
        else if (!isPanelCommand(item.event)) this.draw(item.event);
      }
    } finally {
      // Commit the saved layout before enabling transitions for live changes.
      void log.offsetHeight;
      delete log.dataset.replaying;
      this.#isReplaying = false;
    }
  }

  /**
   * An orchestrator restart cannot resume an old provider process. Keep its useful receipt, but never
   * leave a dead approval button or an endlessly "Working" card behind.
   */
  #settleHistory(state: ChatState): void {
    for (const id of abandonedApprovals(state)) {
      const data = { id, outcome: 'rejected', detail: RUN_TEXT.interrupted } as const;
      this.changes.onEvent(
        { seq: 0, epoch: '', type: ORCHESTRATOR_EVENT.approvalResolved, ts: Date.now(), data },
        () => this.transcript.log,
        'history',
      );
    }

    this.#interruptRun();
    this.#options.onBusyChange(false);
  }

  /** Reopened while a reply is running: keep Stop available and say what it's waiting for. */
  #resumeRun({ approvals = [], timeoutWarning, replyText, replyPreview }: ChatState): void {
    this.#options.onBusyChange(true);
    const run = this.#runOf(undefined);
    // A card says that for itself.
    run.setWord(approvals.length > 0 ? null : RUN_TEXT.stillWorking);
    if (replyText) run.addText(replyText);
    if (replyPreview) run.previewText(replyPreview);
    if (timeoutWarning) this.#showTimeoutWarning(timeoutWarning);
  }

  /** Saving a chat is no reply, so its card goes in the chat itself. */
  #cardSlot(event: OrchestratorEvent): HTMLElement {
    const isSavedChat = event.type === ORCHESTRATOR_EVENT.approvalRequest && event.data.tool === SAVE_CHAT_TOOL;
    return isSavedChat ? this.transcript.log : this.#runOf(event.turnId).slot;
  }

  #runOf(turnId: string | undefined): RunView {
    if (this.#run?.claims(turnId)) return this.#run;

    // One chat can only have one active turn. This can occur while replaying an older orchestrator's
    // unfinished receipt just before a queued request starts on the new orchestrator.
    this.#interruptRun();
    const run = this.#createRun(turnId);
    this.#run = run;
    this.transcript.addRun(run);
    return run;
  }

  #interruptRun(): void {
    this.#run?.interrupt();
    this.#run?.destroy();
    this.#run = null;
  }

  #imagePreferences(): ImagePreferences {
    return {
      chatId: this.#options.chatId(),
      allowInternetImages: this.#options.dependencies.prefs.get().allowInternetImages === true,
    };
  }

  #createRun(turnId: string | undefined): RunView {
    const { controls, contextChips, dependencies } = this.#options;
    const { doc, editor, prefs } = dependencies;
    const orchestrator = dependencies.orchestrator;
    const chatId = this.#options.chatId();
    return new RunView({
      ...(orchestrator?.prompt && chatId
        ? {
            inspect: (root: HTMLElement, id: string, usage: string) =>
              void showPrompt(root, () => orchestrator.prompt(chatId, id), usage),
          }
        : {}),
      doc,
      editor,
      imagePreferences: () => this.#imagePreferences(),
      turnId,
      label: this.#modelLabel(controls.providerId, controls.modelId),
      isDetailed: () => prefs.get().activityDetail === 'detailed',
      autoFoldActivity: () => prefs.get().autoFoldActivity !== false,
      showsThinking: () => prefs.get().showThinking !== false,
      showsActions: () => prefs.get().showActions !== false,
      settingsButton: createActivitySettingsButton(doc, { prefs, onChange: dependencies.onActivityPrefs }),
      hasWaitingCard: () => this.changes.pending().some(needsReview),
      onContextOpen: (run) => {
        if (this.#contextRun !== run) this.#contextRun?.context.close();

        this.#contextRun = run;
      },
      // The newest turn is what the composer's ring shows.
      onContextUse: (context) => contextChips.setUsed(context),
      onBranch: this.#options.onBranch,
      onPin: this.#options.onPin,
    });
  }

  #modelLabel(provider: string | undefined, model: string | undefined): string {
    const providers: readonly ProviderInfo[] = this.#options.dependencies.providers();
    return replyModelLabel(providers, provider, model);
  }

  #isLocalModel(): boolean {
    return this.#options.controls.providerId === 'ollama';
  }

  #createHandlers(): EventHandlers {
    return {
      ...runEventHandlers({ run: (event) => this.#runOf(event.turnId), isLocalModel: () => this.#isLocalModel() }),
      [ORCHESTRATOR_EVENT.turnQueued]: (event) => this.#addQueued(event),
      [ORCHESTRATOR_EVENT.turnDequeued]: (event) => this.queue.remove(event.data.id),
      [ORCHESTRATOR_EVENT.turnQueueFailed]: (event) => {
        this.queue.remove(event.data.id);
        this.alert(event.data.message ?? CHAT_VIEW_TEXT.unknownError, {
          ...{ source: 'queue', turnId: event.turnId, isError: true },
        });
        this.transcript.addError(CHAT_VIEW_TEXT.queuedTaskFailed(event.data.message), event.ts);
      },
      [ORCHESTRATOR_EVENT.turnStart]: (event) => this.#startTurn(event),
      [ORCHESTRATOR_EVENT.turnEnd]: (event) => {
        this.#run?.finish(event.data, event.ts);
        this.#run = null;
        this.#options.onTurnEnd();
      },
      [ORCHESTRATOR_EVENT.turnTimeoutWarning]: (event) => {
        if (!this.#isReplaying) {
          recordWarning('Paid API timeout warning', {
            source: 'api-watchdog',
            turnId: event.turnId,
            elapsedMs: event.data.elapsedMs,
            timeoutMs: event.data.timeoutMs,
          });
        }

        if (event.turnId !== undefined) this.#showTimeoutWarning({ turnId: event.turnId, ...event.data });
      },
      [ORCHESTRATOR_EVENT.planUsage]: (event) => this.#options.dependencies.onUsage(event.data),
      [ORCHESTRATOR_EVENT.notice]: (event) => {
        this.alert(event.data.message, { source: 'chat', code: event.data.code, turnId: event.turnId });

        // Log live repeats above, but keep them out of the run card and transcript.
        if (
          event.data.code !== 'chat.notification' &&
          isMutedNotice(this.#options.dependencies.doc, event.data.message, this.#isReplaying ? event.ts : undefined)
        ) {
          return;
        }

        if (this.#run) this.#run.insertNotice(this.transcript.createNotice(event.data.message));
        else this.transcript.addNotice(event.data.message);
      },
      [ORCHESTRATOR_EVENT.error]: (event) => {
        const message = event.data.message ?? CHAT_VIEW_TEXT.unknownError;
        this.alert(message, { source: 'chat', turnId: event.turnId, isError: true });
        if (this.#run) this.#run.insertNotice(this.transcript.createError(message, event.ts), { isFailure: true });
        else this.transcript.addError(message, event.ts);
      },
    };
  }

  #startTurn({ turnId, ts, data }: OrchestratorEventOf<typeof ORCHESTRATOR_EVENT.turnStart>): void {
    this.#options.onBusyChange(true);
    const run = this.#runOf(turnId);
    run.begin(this.#modelLabel(data.provider, data.model), Number.isFinite(ts) ? ts : undefined);
    run.setWord(RUN_TEXT.startingTask);
  }

  #addQueued({ data }: OrchestratorEventOf<typeof ORCHESTRATOR_EVENT.turnQueued>): void {
    const { id, queuedAt = Date.now(), text, provider, model, position = this.queue.size + 1 } = data;
    this.queue.add({ id, queuedAt, text, providerId: provider, model, effort: '', contextUuids: [] }, position);
  }

  #showTimeoutWarning(warning: ApiTimeoutWarning): void {
    const { turnId } = warning;
    this.#runOf(turnId).showTimeoutWarning(warning, async () => {
      const { orchestrator } = this.#options.dependencies;
      const chatId = this.#options.chatId();
      if (!orchestrator || !chatId || !turnId) return false;

      return (await orchestrator.continueWithoutTimeout(chatId, turnId)).continued;
    });
  }
}

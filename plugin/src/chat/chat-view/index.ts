import { editModePrompt } from '../mode-prompt.ts';
import { chatViewLayout } from './chat-view-layout.ts';
import { projectOptions } from './project-options.ts';
import { branchChat } from './branch-chat.ts';
import { FastNote } from './fast-note.ts';
import { saveChat } from './save-chat.ts';
import { modelAction, handOffModel } from './model-route.ts';
import { forgetChoices, visibilityAction, restoredChoices, shareSubject } from './view-decisions.ts';
import type { OrchestratorEvent, ChatMeta, ChatState, Job } from '../../contracts/plugin-contracts.ts';
import { updateElement, createElement } from '../../shared/dom/element.ts';
import type { ModelChoice } from '../../shared/popup-menu/index.ts';
import type { Tab } from '../../workspace/tab-layout/index.ts';
import type { ContextChips, CurrentContextPage } from '../context-chips/index.ts';
import { ModelControls } from '../model-controls/index.ts';
import { createContextChips } from './chat-context.ts';
import { ChatDialogs, dictationFor } from './chat-dialogs.ts';
import { markActivityPreferences } from './activity-settings.ts';
import { ChatFeed } from './chat-feed.ts';
import type { ChatStatus } from './chat-status.ts';
import { ChatStream } from './chat-stream.ts';
import { CHAT_VIEW_CLASS, CHAT_VIEW_TEXT } from './chat-view-constants.ts';
import { Composer, type ComposerOptions, type Draft } from './composer.ts';
import { DraftBar, UsageBanner, type DecideDraft } from './composer-bars.ts';
import { commandActions, chatMenuRows, settingsMenuRows } from './composer-menus.ts';
import { isPanelCommand, obeyPanelCommand } from './event-handlers.ts';
import { MessageSender } from './message-sender.ts';
import { pinReply } from './pin-reply.ts';
import { ShareCheck } from './share-check.ts';
import { StatusTracker } from './status-tracker.ts';
import type { ViewDeps } from './types.ts';

export type { ViewDeps } from './types.ts';

/** One chat in one tab: what was said, the reply that runs, and the box you write in. */
export class ChatView {
  readonly root: HTMLElement;
  readonly tab: Tab;
  readonly #services: ViewDeps['services'];
  readonly #callbacks: ViewDeps['callbacks'];
  readonly #controls: ModelControls;
  readonly #contextChips: ContextChips;
  readonly #feed: ChatFeed;
  readonly #composer: Composer;
  readonly #share: ShareCheck;
  readonly #draftBar: DraftBar;
  readonly #banner: UsageBanner;
  readonly #dialogs: ChatDialogs;
  readonly #stream: ChatStream;
  readonly #sender: MessageSender;
  readonly #listeners = new AbortController();
  readonly #status: StatusTracker;
  #title: string;
  #isBusy = false;
  #isCancelling = false;
  #isVisible = false;
  #preparedFilter = '';
  readonly #fastNote = new FastNote((text) => this.#tell(text));

  constructor(tab: Tab, title: string, { services, callbacks }: ViewDeps) {
    const { doc, editor } = services;
    this.tab = tab;
    this.#title = title;
    this.#services = services;
    this.#callbacks = callbacks;
    this.root = createElement(doc, 'div', { className: CHAT_VIEW_CLASS.view, hidden: true });
    this.#status = new StatusTracker({
      root: this.root,
      signal: this.#listeners.signal,
      isBusy: () => this.#isBusy,
      isVisible: () => this.#isVisible,
      cards: () => this.#feed.changes.pending(),
      onChange: callbacks.onChange,
    });
    this.#controls = this.#createModelControls();
    this.#contextChips = createContextChips({ ...services, onPrefs: callbacks.onPrefs }, this.#controls, tab);
    this.#dialogs = new ChatDialogs(this.root, { ...services, callbacks }, this.#controls);
    this.#draftBar = new DraftBar(doc);
    this.#banner = new UsageBanner(doc, (url) => editor.openExternal(url));
    this.#share = this.#createShareCheck();
    this.#composer = new Composer(this.#composerOptions(), this.root);
    this.#feed = new ChatFeed({
      dependencies: { ...services, onUsage: callbacks.onUsage, onActivityPrefs: callbacks.onActivityPrefs },
      controls: this.#controls,
      contextChips: this.#contextChips,
      isBrowserLocal: this.#isBrowserLocal,
      chatId: () => this.tab.chatId,
      onSuggestion: (prompt) => this.#ask(prompt),
      onBranch: (replyId) => branchChat(callbacks, replyId, (message) => this.#tell(message)),
      onPin: pinReply(services, callbacks, { chatId: () => this.tab.chatId, tell: (text) => this.#tell(text) }),
      onBusyChange: (isBusy) => this.#setBusy(isBusy),
      onWaitingChange: () => this.#status.report(),
      onTurnEnd: () => this.#endTurn(),
    });
    this.#stream = this.#createStream();
    this.#sender = this.#createSender();
    this.#buildView();
    this.showActivityPreferences();
  }

  get title(): string {
    return this.#title;
  }

  get selectedProvider(): string {
    return this.#controls.providerId;
  }

  get busy(): boolean {
    return this.#isBusy;
  }

  /** Null for a chat that hasn't started, was stopped, or finished and was looked at. */
  get status(): ChatStatus | null {
    return this.#status.status;
  }

  /** Nothing here yet, so opening a chat can use this tab. */
  get unused(): boolean {
    return this.tab.chatId === null && !this.#isBusy && this.#composer.isEmpty;
  }

  get focused(): boolean {
    return this.#composer.isFocused;
  }

  get #isBrowserLocal(): boolean {
    return this.#services.engine === 'plugin';
  }

  // ---------- lifecycle ----------

  async load(): Promise<void> {
    await this.#stream.load();
  }

  /** For a tab restored behind another one: reads how its chat stands, and follows a reply that still runs. */
  async readStatus(): Promise<void> {
    const state = await this.#stream.peek();
    if (!state) return;
    if (state.busy) return this.#stream.load(state);

    this.#status.readStored(state);
    this.#status.report();
  }

  /** Puts a chat into this tab. */
  async openChat(chatId: string, title: string): Promise<void> {
    if (this.tab.chatId !== chatId) this.#controls.resetContinueMode();

    this.tab.chatId = chatId;
    forgetChoices(this.tab);
    this.#controls.paintOptions();
    this.#title = title;
    await this.load();
  }

  setVisible(isVisible: boolean): void {
    if (this.#isVisible === isVisible) return;

    this.#isVisible = isVisible;
    updateElement(this.root, { hidden: !isVisible });
    if (isVisible) {
      this.#status.markSeen();
      this.#prepareFilter();
    } else {
      this.#preparedFilter = '';
    }

    const action = visibilityAction({
      visible: isVisible,
      busy: this.#isBusy,
      chatId: this.tab.chatId,
      streamOpen: this.#stream.isOpen,
    });
    if (action === 'load') void this.load();
    if (action === 'resume') void this.#stream.resume();
    if (action === 'scroll') this.#feed.transcript.scrollToEnd();
    if (action === 'release') this.#stream.release();
  }

  /** Moving a view in the DOM resets its scroll position. */
  keepScroll(): void {
    this.#feed.transcript.keepScroll(this.#isVisible);
  }

  restoreScroll(): void {
    this.#feed.transcript.restoreScroll();
  }

  destroy(): void {
    this.#listeners.abort();
    this.#stream.destroy();
    this.#share.destroy();
    this.#controls.destroy();
    this.#composer.destroy();
    this.#contextChips.destroy();
    this.#feed.destroy();
  }

  // ---------- what the panel tells a chat ----------

  get isDictating(): boolean {
    return this.#composer.isDictating;
  }

  toggleMicrophone(): Promise<void> {
    return this.#composer.toggleMicrophone();
  }

  focus(): void {
    this.#composer.focus();
  }

  /** The unsent message, for a panel that replaces this one. Null when the box is empty. */
  get draft(): Draft | null {
    return this.#composer.isEmpty ? null : this.#composer.draft;
  }

  restoreDraft(draft: Draft): void {
    this.#composer.restore(draft);
  }

  openPinnedAnswers(): void {
    this.#dialogs.openPinnedAnswers((question) => this.#ask(question));
  }

  /** ⌘↩ on a card. False if none is waiting. */
  applyCard(): boolean {
    return this.#feed.changes.applyWaiting();
  }

  setPage(page: CurrentContextPage): void {
    this.#contextChips.setPage(page);
    this.#composer.project.refresh();
    if (this.#feed.transcript.showsSuggestions) this.#feed.showSuggestions();
  }

  pin(blocks: { uuid: string; title: string }[]): void {
    this.#contextChips.pin(blocks);
  }

  /** An @ai reply that isn't in your notes yet: it can be applied from here too. */
  setDraft(job: Job | null, decide: DecideDraft): void {
    this.#draftBar.show(job, decide);
  }

  /** News about your plan, above the box. */
  setBanner(text: string | null, close: () => void): void {
    this.#banner.show(text, close);
  }

  /** Context choices are shared across tabs; leave an open picker anchored until it closes. */
  refreshPrefs(): void {
    if (!this.#contextChips.isOpen) this.#contextChips.render();

    this.#controls.paintOptions();
    this.#prepareFilter();
  }

  /** Shows or hides parts of every reply, finished ones too. Nothing drawn is lost, so each can come back. */
  showActivityPreferences(): void {
    markActivityPreferences(this.root, this.#services.prefs.get());
    this.#feed.refreshActivity();
  }

  /** This tab's model, or the default until it has one. */
  fillProviders(): void {
    this.#controls.showTabChoice();
    this.#prepareFilter();
    this.#callbacks.onProviderChange();
  }

  // ---------- sending ----------

  async send(): Promise<void> {
    await this.#sender.send();
  }

  async #stop(): Promise<void> {
    if (!this.tab.chatId || this.#isCancelling) return;

    this.#setCancelling(true);
    const cancelled = await this.#stream.cancel(this.tab.chatId, () => this.#tell(CHAT_VIEW_TEXT.stopFailed));
    // The orchestrator rejected the cancellation because that turn already ended. Restore the normal
    // control immediately; otherwise turn.end owns the transition back to idle.
    if (!cancelled) this.#setCancelling(false);
  }

  #setCancelling(isCancelling: boolean): void {
    this.#isCancelling = isCancelling;
    this.#composer.setCancelling(isCancelling);
  }

  #setBusy(isBusy: boolean): void {
    this.#isBusy = isBusy;
    this.#status.report();

    if (!isBusy) this.#setCancelling(false);

    this.#stream.watch(isBusy);
    this.#composer.setBusy(isBusy);
  }

  #endTurn(): void {
    this.#status.endTurn();
    this.#setBusy(false);
    if (!this.#isVisible) this.#stream.release();

    this.#share.resume();
  }

  // ---------- the chat's events ----------

  #show(state: ChatState): void {
    this.#status.readStored(state);
    this.#setBusy(false);
    this.#title = state.chat.title;
    this.#adoptChoices(state.chat);
    this.#composer.project.showRecorded(state.chat.project);
    this.#feed.show(state);
    this.#callbacks.onChange();
    void this.#share.check();
  }

  /** A chat opened from the list continues on the model it last used. */
  #adoptChoices(chat: ChatMeta): void {
    const choices = restoredChoices(this.tab, chat);
    if (!choices) return;

    Object.assign(this.tab, choices);
    this.fillProviders();
  }

  #onEvent(event: OrchestratorEvent): void {
    if (isPanelCommand(event)) return obeyPanelCommand(event, this.#services);

    this.#status.receive(event);
    this.#feed.draw(event);
    this.#status.report();
  }

  // ---------- the composer's choices ----------

  // A blank tab has no stored chat until its first send. Warm the CLI without creating one.
  #prepareFilter(): void {
    const { orchestrator, providers } = this.#services;
    if (!this.#isVisible || this.tab.chatId || !orchestrator || this.#isBrowserLocal) return;

    const { providerId, search } = this.#controls;
    const settings = search?.settings;
    if (
      !search ||
      !settings?.filterResults ||
      !['codex', 'claude'].includes(settings.filterProvider) ||
      !providers().some((provider) => provider.id === providerId && provider.locality === 'cloud')
    ) {
      this.#preparedFilter = '';
      return;
    }

    const key = JSON.stringify([providerId, settings.filterProvider, settings.filterModel, settings.filterEffort]);
    if (key === this.#preparedFilter) return;
    this.#preparedFilter = key;
    void orchestrator.prepareFilter(providerId, search).catch(() => {
      if (this.#preparedFilter === key) this.#preparedFilter = '';
    });
  }

  #createModelControls(): ModelControls {
    const { doc, editor, prefs, providers } = this.#services;
    return new ModelControls({
      doc,
      tab: this.tab,
      isBrowserLocal: this.#isBrowserLocal,
      providers,
      refreshModels: this.#services.refreshModels,
      preferences: prefs.get,
      onPickModel: (choice) => this.#pickModel(choice),
      onFastChange: (isOn) => this.#fastNote.show(isOn, this.#services.credits()),
      onChange: () => {
        this.#callbacks.onChange();
        this.#prepareFilter();
      },
      openPluginSettings: () => editor.openPluginSettings(),
      openEngineControls: () => this.#dialogs.openEngineControls(),
      openSearchSettings: () => this.#dialogs.openSearchSettings(),
      settingsMenu: () =>
        settingsMenuRows(this.#dialogs, {
          ...{ editor, isBrowserLocal: this.#isBrowserLocal, openRules: this.#callbacks.openRules },
          ...{ tell: (message) => this.#tell(message), ask: (question) => this.#ask(question) },
        }),
    });
  }

  /** Puts a question into the message box, for the user to send. */
  #ask(question: string): void {
    this.#composer.setText(question);
    this.focus();
  }

  #createStream(): ChatStream {
    const { orchestrator } = this.#services;
    const { onConn, onError, onOrchestratorRestart } = this.#callbacks;
    return new ChatStream({
      ...{ orchestrator, onConn, onError, onOrchestratorRestart },
      chatId: () => this.tab.chatId,
      isBusy: () => this.#isBusy,
      isVisible: () => this.#isVisible,
      show: (state) => this.#show(state),
      showBlank: () => {
        this.#feed.showBlank();
        this.#setBusy(false);
      },
      onEvent: (event) => this.#onEvent(event),
      onRelease: () => this.#feed.releaseRun(),
      onReplyLost: () => this.#feed.transcript.addNotice(CHAT_VIEW_TEXT.orchestratorRestarted),
    });
  }

  #createSender(): MessageSender {
    const { orchestrator } = this.#services;
    const { onChatCreated } = this.#callbacks;
    return new MessageSender({
      orchestrator,
      isBrowserLocal: this.#isBrowserLocal,
      controls: this.#controls,
      contextChips: this.#contextChips,
      composer: this.#composer,
      feed: this.#feed,
      stream: this.#stream,
      chatId: () => this.tab.chatId,
      isBusy: () => this.#isBusy,
      setBusy: (isBusy) => this.#setBusy(isBusy),
      onChatCreated: (chat) => {
        this.tab.chatId = chat.id;
        this.#title = chat.title;
        onChatCreated(chat);
      },
    });
  }

  #createShareCheck(): ShareCheck {
    const { doc, orchestrator, providers } = this.#services;
    return new ShareCheck({
      doc,
      orchestrator: () => orchestrator,
      providers,
      subject: () => shareSubject(this.tab.chatId, this.#controls.providerId),
      isBusy: () => this.#isBusy,
      onChange: () => this.#composer.refresh(),
      onAnswered: () => this.focus(),
    });
  }

  #composerOptions(): ComposerOptions {
    const [tab, controls, services] = [this.tab, this.#controls, this.#services];
    // The helper window can send messages but only Logseq can edit global prompts.
    const prompts = services.editor.openGoals ? services.orchestrator : null;
    return {
      doc: services.doc,
      isBrowserLocal: this.#isBrowserLocal,
      controls,
      contextChips: this.#contextChips,
      dictation: dictationFor(this.#services, this.root),
      skills: this.#services.skills,
      mcpServers: this.#services.mcpServers,
      project: projectOptions({ tab, controls, services, callbacks: this.#callbacks }),
      isHeld: () => this.#share.question.isOpen,
      onTyping: this.#isBrowserLocal ? services.prepareSearch : undefined,
      onSend: () => void this.send(),
      onStop: () => void this.#stop(),
      chatMenu: () =>
        chatMenuRows({
          continueRows: controls.continueMenu(
            prompts ? () => editModePrompt(services.doc, prompts, 'continue') : undefined,
          ),
          editGoal: prompts ? () => editModePrompt(services.doc, prompts, 'goal') : undefined,
          ...commandActions(controls.providerId, this.#composer),
          isBrowserLocal: this.#isBrowserLocal,
          isPreviewDisabled: this.#isBusy || !this.#composer.isReady,
          isChatDisabled: !this.tab.chatId || this.#isBusy,
          preview: () => void this.#sender.preview(this.root),
          saveChat: () => void saveChat(this.#services.orchestrator, this.tab.chatId, this.#feed.transcript),
        }),
    };
  }

  #buildView(): void {
    const { workspace, foot } = chatViewLayout(this.#services.doc, this.#feed, {
      above: [this.#composer.project.card.root, this.#draftBar.root, this.#share.question.root, this.#banner.root],
      composer: this.#composer.root,
    });
    this.root.addEventListener('pointerdown', this.#callbacks.onFocus, { signal: this.#listeners.signal });
    this.root.addEventListener('focusin', this.#callbacks.onFocus, { signal: this.#listeners.signal });
    this.root.append(workspace, foot);
    this.#contextChips.render();
  }

  #pickModel(choice: ModelChoice): void {
    const action = modelAction({
      route: this.#services.routeForProvider?.(choice.provider),
      engine: this.#services.engine,
      hasChat: Boolean(this.tab.chatId),
      isBusy: this.#isBusy,
    });
    if (action === 'move') return this.#callbacks.onRouteChoice?.(choice);

    if (action === 'busy') return void this.#tell(CHAT_VIEW_TEXT.handOffWhileBusy);
    if (action === 'handoff') return void handOffModel(this.#callbacks, choice, (message) => this.#tell(message));

    if (this.#controls.select(choice)) void this.#share.check();

    this.#callbacks.onProviderChange();
  }

  #tell(text: string): HTMLElement {
    const notice = this.#feed.transcript.addNotice(text);
    this.#feed.transcript.scrollToEnd();
    return notice;
  }
}

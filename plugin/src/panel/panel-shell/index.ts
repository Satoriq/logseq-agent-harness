import type { FloatingPanel } from '../floating-panel/index.ts';
import { omitUndefined } from '../../../../core/src/shared/objects.ts';
import { chatServices } from './chat-services.ts';
import { refreshActivityDefault } from '../../chat/chat-view/activity-disclosure.ts';
import { ChatView } from '../../chat/chat-view/index.ts';
import type { ViewDeps } from '../../chat/chat-view/index.ts';
import type { CurrentContextPage } from '../../chat/context-chips/index.ts';
import { Inbox } from '../../chat/inbox-view/index.ts';
import type { Appearance, OrchestratorEvent } from '../../contracts/plugin-contracts.ts';
import { applyAppearance } from '../../settings/appearance-settings/index.ts';
import { createElement } from '../../shared/dom/element.ts';
import type { ModelChoice } from '../../shared/popup-menu/index.ts';
import { routeTab } from '../../workspace/tab-layout/index.ts';
import type { Tab } from '../../workspace/tab-layout/index.ts';
import { linkTabPanel } from '../tab-strip/index.ts';
import { AppCards } from './app-cards.ts';
import { ConnectionStatus } from './connection-status.ts';
import { engineOf, Engines, showsChat } from './engines.ts';
import type { Engine, EngineChat } from './engines.ts';
import { InstructionsPage } from './instructions-page.ts';
import { continuousButton } from './continuous.ts';
import { createJobsButton, type JobsButton } from './jobs-button.ts';
import { HeadBadges } from './head-badges.ts';
import { catchPanelKeys, runPanelShortcut } from './panel-keys.ts';
import { PanelMicrophone } from './panel-microphone.ts';
import { createPanelHead } from './panel-head.ts';
import { PANEL_CLASS, PANEL_TEXT, SIDEBAR_TEXT } from './panel-shell-constants.ts';
import { restoreLayout, upgradeSavedProvider } from './saved-layout.ts';
import { Sidebar } from './sidebar.ts';
import { createTab, TabWorkspace } from './tab-workspace.ts';
import { CarriedDrafts, collectDrafts } from './carried-drafts.ts';
import type { CarriedDraft } from './carried-drafts.ts';
import type { PanelDeps } from './types.ts';
import { UsageWarning } from './usage-warning.ts';

export type { PanelDeps } from './types.ts';

/**
 * The panel's shell: the top bar, the sidebar with your chats, your instructions, the Inbox, and
 * the tabs and splits. Each tab is a ChatView (chat/chat-view). It depends on nothing
 * Logseq-specific except the EditorPort, so it can be tested in a plain browser page.
 */
export class Panel {
  readonly root: HTMLElement;
  readonly #dependencies: PanelDeps;
  readonly #engines: Engines;
  readonly #connection: ConnectionStatus;
  readonly #sidebar: Sidebar;
  readonly #workspace: TabWorkspace;
  readonly #inbox: Inbox;
  readonly #usage: UsageWarning;
  readonly #appCards: AppCards;
  readonly #badges: HeadBadges;
  readonly #jobs: JobsButton;
  readonly #listeners = new AbortController();
  readonly #carriedDrafts: CarriedDrafts;
  #started: Promise<void> = Promise.resolve();
  #page: CurrentContextPage = null;
  readonly #instructions: InstructionsPage;
  readonly microphone = new PanelMicrophone(() => this.#workspace);

  constructor({ root, floating }: { root: HTMLElement; floating: FloatingPanel | null }, dependencies: PanelDeps) {
    const { doc, prefs } = dependencies;
    this.root = root;
    this.#dependencies = dependencies;
    this.#carriedDrafts = new CarriedDrafts(dependencies.drafts);
    applyAppearance(root, prefs.get().appearance);
    this.#engines = new Engines(dependencies, () => prefs.get().provider);
    this.#connection = new ConnectionStatus(doc, this.#engines, dependencies.editor.openExternal);
    this.#workspace = this.#createWorkspace();
    this.#sidebar = this.#createSidebar();
    this.#usage = new UsageWarning(() => this.#workspace.views);
    this.#inbox = this.#createInbox();
    this.#appCards = new AppCards(doc, dependencies.orchestrator);
    this.#badges = new HeadBadges(dependencies, {
      signal: this.#listeners.signal,
      openPinned: () => this.#workspace.focusedView?.openPinnedAnswers(),
    });
    this.#jobs = createJobsButton(dependencies, {
      ...{ host: root, engines: this.#engines, signal: this.#listeners.signal, page: () => this.#page },
      openChat: (id) => void this.showChat(id),
    });
    this.#instructions = new InstructionsPage(dependencies, {
      workspaceRoot: this.#workspace.root,
      markOpen: (isOpen) => this.#sidebar.markInstructions(isOpen),
      onClosed: () => this.focus(),
    });
    catchPanelKeys({
      panelRoot: root,
      signal: this.#listeners.signal,
      preferences: () => prefs.get(),
      canRun: () => this.#workspace.isOpen && !this.#instructions.isOpen,
      run: (action) => runPanelShortcut(action, { workspace: this.#workspace, sidebar: this.#sidebar }),
      applyCard: () => this.#workspace.focusedView?.applyCard() === true,
    });
    this.#build(floating);
  }

  // ---------- lifecycle ----------

  start(): Promise<void> {
    this.#started = this.#connect();
    return this.#started;
  }

  destroy(): void {
    this.#listeners.abort();
    this.#instructions.destroy();
    this.#inbox.destroy();
    this.#workspace.destroy();
    this.#appCards.clear();
    // The root is the host's and outlives this panel (pop-out and back); the next panel builds its own parts.
    for (const part of this.#parts) part.remove();
  }

  focus(): void {
    this.#workspace.focusedView?.focus();
  }

  /** Unsent messages by tab id, for the panel that replaces this one. */
  drafts(): ReadonlyMap<string, CarriedDraft> {
    return collectDrafts(this.#workspace.viewsByTab);
  }

  // ---------- what the plugin tells the panel ----------

  /** The default model changed. A tab that has its own stays as it is. */
  defaultsChanged(): void {
    this.#workspace.followDefaults((tab) => this.#engines.routeUnusedTab(tab));
  }

  refreshApprovals(): void {
    for (const view of this.#workspace.views) view.refreshPrefs();
  }

  /** Typography and colours apply to this panel immediately, without changing Logseq itself. */
  appearanceChanged(appearance: Appearance): void {
    applyAppearance(this.root, appearance);
  }

  /** A separate window can miss changes while hidden, including the Orchestrator coming online. */
  async refreshWindow(): Promise<void> {
    await this.#started;
    if (!this.#workspace.isOpen) return this.start();

    const [modelsChanged] = await Promise.all([this.#engines.refreshModels(), this.inboxChanged(), this.jobsChanged()]);
    if (modelsChanged) this.defaultsChanged();
  }

  /** The Inbox changed: an answer also means a new chat for the list. */
  async inboxChanged(): Promise<void> {
    await this.#started;
    await this.#inbox.refresh();
    await this.#engines.refreshChats('orchestrator');
    this.#sidebar.refresh();
  }

  /** A job was made, changed, or ran. Its run is a chat for the list. */
  async jobsChanged(): Promise<void> {
    await this.#started;
    await this.#jobs.refresh();
  }

  /** An approval event from a connected app (app/orchestrator-channels.ts follows those, even with the panel closed). */
  appEvent(event: OrchestratorEvent): void {
    this.#appCards.draw(event);
  }

  /** Open the affected chat so its ordinary save approval is visible. */
  async reviewUnsavedChat(id: string, graph: string): Promise<number> {
    const { orchestrator } = this.#dependencies;
    if (!orchestrator) throw new Error('Connect the Orchestrator to save this chat.');

    await this.showChat(id);
    return (await orchestrator.saveChat(id, graph)).messages;
  }

  /** Shows a chat, in a new tab if it isn't in one. The list may be older than the chat. */
  async showChat(id: string): Promise<void> {
    await this.#started;
    const engine = this.#engines.findChat(id, 'plugin') ? 'plugin' : 'orchestrator';

    if (!this.#engines.findChat(id, engine)) {
      await this.#engines.refreshChats(engine);
      this.#sidebar.refresh();
    }

    const title = this.#engines.findChat(id, engine)?.title ?? PANEL_TEXT.untitledChat;
    await this.#workspace.openChat(id, engine, title);
  }

  /** The Orchestrator restarted, or an API key was saved or removed: reload the Model menu. */
  async providersChanged(): Promise<void> {
    const { orchestrator } = this.#dependencies;
    if (!orchestrator) return;

    try {
      await this.#engines.loadOrchestrator();
      this.#connection.showConnection({ state: 'live', mode: orchestrator.mode });
      this.defaultsChanged();
      this.#sidebar.refresh();
    } catch (error) {
      this.#connection.showOrchestratorError(error);
    }
  }

  /** The local models changed (installed or deleted): menus show the new list. */
  async localModelsChanged(): Promise<void> {
    try {
      await this.#engines.refreshLocalModels();
    } catch (error) {
      this.#connection.showLocalError(error);
      return;
    }

    if (this.#listeners.signal.aborted) return;

    for (const view of this.#workspace.views) view.fillProviders();
  }

  /** Creates a graph-bound native DB chat tab. */
  async openPluginEngineChat(): Promise<void> {
    if (!this.#dependencies.pluginEngine) throw new Error('this build has no Plugin engine chat route');

    await this.#engines.loadLocal();

    if (this.#workspace.isOpen) {
      this.#workspace.newTab({ engine: 'plugin' });
      return;
    }

    this.#connection.hideSetup();
    this.#workspace.openWith(createTab('plugin'));
  }

  /** Called on route changes: the page chip follows the page you're viewing. */
  setCurrentPage(page: CurrentContextPage): void {
    this.#page = page;
    for (const view of this.#workspace.views) view.setPage(page);
    this.#badges.refresh();
  }

  /** Pins blocks (e.g. from the block menu) as context for the next messages, in the tab you're in. */
  pinBlocks(blocks: { uuid: string; title: string }[]): void {
    this.#workspace.focusedView?.pin(blocks);
  }

  // ---------- engines ----------

  async #connect(): Promise<void> {
    const failures = await this.#engines.connect();
    if (this.#listeners.signal.aborted) return;

    if (!this.#engines.isReady('plugin') && !this.#engines.isReady('orchestrator')) {
      this.#connection.showNoEngine(failures, this.#dependencies.orchestrator !== null);
      return;
    }

    upgradeSavedProvider(this.#dependencies.prefs, this.#engines);
    this.#connection.hideSetup();
    this.#connection.showReady(failures);
    const { prefs, drafts } = this.#dependencies;
    this.#workspace.open(restoreLayout(prefs.get().layout, this.#engines, drafts));
    void this.#inbox.refresh();
    void this.#jobs.refresh();
    this.#badges.refresh();
  }

  /** Continues a started chat on the other engine: its text goes into a new chat there, and this tab follows it. */
  async #handOff(tab: Tab, choice: ModelChoice): Promise<void> {
    const engine = this.#engines.engineFor(choice.provider);
    if (!tab.chatId || !engine || engine === engineOf(tab)) return;

    const chatId = await this.#engines.copyChat(tab.chatId, engine);
    Object.assign(tab, { chatId } satisfies Partial<Tab>);
    routeTab(tab, engine, choice);
    await this.#engines.refreshChats(engine);
    this.#workspace.rebuild(tab);
  }

  /** Tries another direction from one reply: the original chat and its tab stay as they are. */
  async #branch({ chatId }: Tab, engine: Engine, replyId: string): Promise<void> {
    if (!chatId) return;

    const chat = await this.#engines.branchChat(chatId, engine, replyId);
    if (this.#listeners.signal.aborted) return;

    this.#workspace.newTab({ chatId: chat.id, engine });
  }

  /** A new chat for another project, with the same model. This chat's own settings stay with it. */
  #openForProject({ provider, model, effort }: Tab, engine: Engine, project: string): void {
    this.#workspace.newTab({ engine, choices: { ...omitUndefined({ provider, model, effort }), project } });
  }

  /** An empty tab can become the model's route without making the user choose an engine first. */
  #chooseRoute(tab: Tab, choice: ModelChoice): void {
    const engine = this.#engines.engineFor(choice.provider);
    if (tab.chatId || !engine) return;

    routeTab(tab, engine, choice);
    this.#workspace.rebuild(tab);
  }

  async #deleteChat({ chat, engine }: EngineChat, removeArchive: boolean, remember: boolean): Promise<void> {
    try {
      await this.#engines.deleteChat(chat.id, engine, removeArchive);
      if (remember) this.#dependencies.archivePreference?.save(removeArchive);
    } catch (error) {
      this.#connection.warn(SIDEBAR_TEXT.deleteFailed((error as Error).message));
      this.#sidebar.refresh();
      return;
    }

    this.#workspace.closeChat(chat.id, engine);
    const { prefs } = this.#dependencies;
    if (prefs.get().chatId === chat.id) prefs.set({ chatId: null });

    this.#sidebar.refresh();
  }

  // ---------- chats in tabs ----------

  #createView(tab: Tab): ChatView {
    const title = this.#engines.findChat(tab.chatId, engineOf(tab))?.title ?? PANEL_TEXT.newChat;
    const credits = (): boolean => this.#usage.hasCredits;
    const services = chatServices(this.#dependencies, { engine: engineOf(tab), engines: this.#engines, credits });
    const view = new ChatView(tab, title, { services, callbacks: this.#chatCallbacks(tab) });
    linkTabPanel(view.root, tab.id);
    view.setPage(this.#page);
    view.fillProviders();
    this.#usage.paint(view);
    this.#paintDraft(view);
    this.#carriedDrafts.restoreInto(tab.id, view);
    return view;
  }

  #chatCallbacks(tab: Tab): ViewDeps['callbacks'] {
    const engine = engineOf(tab);
    const isLocal = engine === 'plugin';
    return {
      onChange: () => this.#workspace.refresh(),
      onPrefs: () => this.refreshApprovals(),
      onActivityPrefs: () => this.#showActivityPreferences(),
      onOrchestratorRestart: () => void this.providersChanged(),
      onPins: (pins) => this.#badges.pinned.show(pins),
      onSummaries: (state) => this.#badges.summaries.show(state),
      onUsage: (usage) => this.#usage.note(usage),
      openRules: () => void this.#instructions.openRules(),
      onRouteChoice: (choice) => this.#chooseRoute(tab, choice),
      onHandOff: (choice) => this.#handOff(tab, choice),
      onBranch: (replyId) => this.#branch(tab, engine, replyId),
      onOtherProject: (project) => this.#openForProject(tab, engine, project),
      onProviderChange: () => {
        const view = this.#workspace.viewOf(tab);
        if (view) this.#usage.paint(view);
      },
      onFocus: () => this.#workspace.enter(tab),
      onChatCreated: (chat) => {
        this.#engines.addChat(chat, engine);
        this.#sidebar.refresh();
      },
      onConn: (connection) => {
        // The header's connection state is the Orchestrator's; the browser engine has no connection to lose.
        if (!isLocal) this.#connection.showConnection(connection);
      },
      onError: (error) => this.#connection.showEngineError(engine, error),
    };
  }

  /** A card's gear changed what replies show, here and in every other tab. */
  #showActivityPreferences(): void {
    for (const view of this.#workspace.views) view.showActivityPreferences();
    refreshActivityDefault(this.root, this.#dependencies.prefs.get());
  }

  #paintDraft(view: ChatView): void {
    const job = this.#inbox.draftFor(view.tab.chatId);
    view.setDraft(job, async (decision) => {
      if (job) await this.#inbox.decide(job, decision);
    });
  }

  #paintDrafts(): void {
    for (const view of this.#workspace.views) this.#paintDraft(view);
  }

  // ---------- parts ----------

  #createWorkspace(): TabWorkspace {
    const { doc, pluginEngine, prefs } = this.#dependencies;
    return new TabWorkspace({
      doc,
      panelRoot: this.root,
      createView: (tab) => this.#createView(tab),
      preferredEngine: () => this.#engines.preferredEngine(),
      saveLayout: (layout) => prefs.set({ layout }),
      // Orchestrator turns keep running after close; a native review card must not outlive its only tab.
      onClosing: (tab) => {
        if (engineOf(tab) === 'plugin' && tab.chatId) {
          void pluginEngine?.cancel(tab.chatId).catch((error: unknown) => this.#connection.showLocalError(error));
        }
      },
      onChange: () => {
        this.#paintDrafts();
        this.#sidebar.refresh();
      },
    });
  }

  #createSidebar(): Sidebar {
    const { doc, editor } = this.#dependencies;
    return new Sidebar({
      doc,
      signal: this.#listeners.signal,
      panelRoot: this.root,
      status: this.#connection.status,
      chats: () => this.#engines.chats,
      stateOf: ({ chat, engine }) => {
        const view = this.#workspace.views.find((candidate) => showsChat(candidate.tab, chat.id, engine));
        const focusedTab = this.#workspace.focusedView?.tab;
        return {
          isShown: focusedTab !== undefined && showsChat(focusedTab, chat.id, engine),
          needsYou: view !== undefined && (view.busy || view.status === 'waiting' || view.status === 'banned'),
        };
      },
      onNewChat: () => this.#workspace.newTab(),
      onInstructions: () => void this.#instructions.toggle(),
      onSettings: () => editor.openPluginSettings(),
      onOpenChat: ({ chat, engine }) => void this.#workspace.openChat(chat.id, engine, chat.title),
      archiveChoice: () => this.#dependencies.archivePreference?.read(),
      onDeleteChat: (item, remove, remember) => void this.#deleteChat(item, remove, remember),
    });
  }

  #createInbox(): Inbox {
    const { doc, orchestrator, editor, prefs } = this.#dependencies;
    return new Inbox({
      doc,
      orchestrator: () => orchestrator,
      editor,
      openChat: (id) => void this.showChat(id),
      onChange: () => this.#paintDrafts(),
      onWarning: (message) => this.#connection.warn(message),
      closed: () => prefs.get().inboxClosed === true,
      setClosed: (inboxClosed) => prefs.set({ inboxClosed }),
    });
  }

  /** What this panel put into its root. */
  #parts: HTMLElement[] = [];

  memoryBadge(count: number, open: () => void): void {
    this.#badges.memory.show(count, open);
  }

  #build(floating: FloatingPanel | null): void {
    const { doc, onClose, windowMove, appMove, headControls } = this.#dependencies;
    const head = createPanelHead(doc, {
      floating,
      ...omitUndefined({ windowMove, appMove, headControls }),
      signal: this.#listeners.signal,
      jobs: this.#jobs.root,
      continuous: continuousButton(this.#dependencies, this.#listeners.signal, (id) => void this.showChat(id)),
      alert: this.#connection.alert,
      onToggleSidebar: () => this.#sidebar.toggle(),
      onNewChat: () => this.#workspace.newTab(),
      onClose,
    });
    head.prepend(...this.#badges.roots);
    const main = createElement(doc, 'div', {
      className: PANEL_CLASS.main,
      children: [head, this.#connection.setup, this.#workspace.root, this.#inbox.root, this.#appCards.root],
    });
    this.#parts = [this.#sidebar.root, this.#sidebar.scrim, main];
    this.root.append(...this.#parts);
  }
}

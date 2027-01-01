import { systemPromptWithUserInstructions } from '../../../core/src/prompts/user-instructions.ts';
import { lexical } from '../engine/lexical/service.ts';
import { IndexNotice } from '../settings/lexical.ts';
import { startLexical, modelSettingsOptions, watchIndexVisibility } from './search-settings.ts';
import { protectLogseqWindow } from '../panel/panel-shell/panel-keys.ts';
import { Suggestions } from '../chat/memory-suggestions/index.ts';
import { recordWarning } from '../shared/warning-log/index.ts';
import type { BlockEntity } from '@logseq/libs/dist/LSPlugin';
import { errorMessage } from '../../../core/src/shared/errors.ts';
import { changedProperties } from '../../../core/src/shared/objects.ts';
import { formatGpuProbe } from '../engine/gpu/index.ts';
import { NativeHuggingFaceChat } from '../engine/native-huggingface-chat.ts';
import { nativeSpeechModel } from '../engine/speech/speech-models.ts';
import { watchApiKeySettings } from '../settings/api-key-settings/index.ts';
import { watchConnectedAppsSettings } from '../settings/connected-apps-card/index.ts';
import { watchMcpServerSettings } from '../settings/mcp-server-settings/index.ts';
import { watchOrchestratorServiceSettings } from '../settings/orchestrator-service-card/index.ts';
import { PluginPanelSync } from './plugin-panel-sync.ts';
import { watchHelperAppSettings } from '../settings/helper-app-card/index.ts';
import { watchKeyboardSettings } from '../settings/keyboard-card/index.ts';
import { watchNativeModelSettings } from '../settings/native-model-settings/index.ts';
import { watchNativePrivacy } from '../settings/native-privacy-settings/index.ts';
import { movedAppAccess } from '../settings/app-access.ts';
import { PAST_CHAT_KEYS } from '../settings/plugin-settings-schema/past-chat-settings.ts';
import { movedVoiceRelease } from '../settings/plugin-settings-schema/voice-settings.ts';
import { prefStore } from '../settings/persisted-preferences/index.ts';
import type { PanelDeps } from '../panel/panel-shell/types.ts';
import { AiMentions, mentionPrompt } from './ai-mentions.ts';
import { watchMentionPrompt } from '../settings/mention-prompt.ts';
import { watchSystemPromptSettings } from '../settings/system-prompt-card/index.ts';
import { showUnsavedChats } from './chat-not-saved.ts';
import { OrchestratorChannels } from './orchestrator-channels.ts';
import { OrchestratorNoteSearch } from './orchestrator-note-search.ts';
import { NOTE_INDEX_STATUS } from './browser-local/browser-local-constants.ts';
import { createSpeechSession, dictationPort, voiceChoiceFromSettings } from './browser-local/dictation.ts';
import { createEngineChatClient } from './browser-local/engine-chat.ts';
import { GpuWorkerSlot } from './browser-local/gpu-worker-slot.ts';
import { LocalModels } from './browser-local/local-models.ts';
import { ModelStatusBoard } from './browser-local/model-status.ts';
import { NoteIndex } from './browser-local/note-index.ts';
import { HelperAppLink } from './helper-app-link.ts';
import { JobNotes } from './job-notes.ts';
import { shareOpenPages } from './share-open-pages.ts';
import { GraphPrivacy } from './graph-privacy.ts';
import { logseqEditor } from './logseq-editor-port.ts';
import {
  orchestratorWindow,
  bringOrchestratorHere,
  createOrchestratorService,
  currentOrchestratorClient,
  currentOrchestratorProbe,
  currentOrchestratorSetup,
  currentSettings,
  editedBlock,
  editingState,
  openErrorLogs,
  watchOrchestratorUpdate,
  watchForOrchestrator,
} from './logseq-host.ts';
import { logseqProjects } from './logseq-projects.ts';
import { ProjectReview } from './project-review.ts';
import { apiKeySettings } from './orchestrator-api-keys.ts';
import { connectedAppsSettings } from './orchestrator-connected-apps.ts';
import { orchestratorMcpServers, mcpServerSettings } from './orchestrator-mcp-servers.ts';
import { savedSettings } from './logseq-saved-settings.ts';
import { logseqSkills } from './logseq-skills.ts';
import { ensureSkillsPage } from './skills-page.ts';
import { PanelHost } from './panel-host.ts';
import { ORCHESTRATOR_WARNING_MS, GPU_CHECK_MESSAGE, HELPER_APP_CHECK_WAIT_MS } from './plugin-entry-constants.ts';
import type { PluginSettings } from './plugin-shell-settings/index.ts';
import { SettingsSync } from './settings-sync.ts';
import { localSearchOptions } from './browser-local/local-search-options.ts';
import { shareAcceptedTerms } from './terms-notice/share-accepted-terms.ts';

const CONNECTION_KEYS = ['orchestratorUrl', 'orchestratorToken'] as const;
const PLACEMENT_KEYS = ['panelSide', 'panelSize', 'collapseFullActivity', 'collapseFloatingActivity'] as const;
const SETTINGS_SECOND_REFRESH_MS = 2_000;

/** The running plugin: makes its parts, connects them, and passes Logseq's events on to them. */
export class PluginApp {
  readonly #document: Document;
  readonly #listeners = new AbortController();
  #settingsTimer: ReturnType<typeof setTimeout> | undefined;
  readonly #gpu = new GpuWorkerSlot();
  /** The voice model's own worker: ending it gives all its memory back while the search models stay loaded. */
  readonly #speechGpu = new GpuWorkerSlot();
  readonly #status = new ModelStatusBoard();
  readonly #notice = new IndexNotice(() => lexical.restart());
  readonly #noteIndex = new NoteIndex(this.#gpu, this.#status);
  readonly #voice = voiceChoiceFromSettings(currentSettings);
  readonly #speech = createSpeechSession(this.#speechGpu, this.#voice);
  readonly #localChat = new NativeHuggingFaceChat({
    worker: this.#gpu.get,
    resetWorker: () => this.#gpu.reset('native Qwen requested a fresh WebGPU worker'),
    retrieve: async (query, request) => {
      const { rag } = await this.#noteIndex.forActiveGraph();
      return rag.context(query, localSearchOptions(currentSettings(), request));
    },
  });
  readonly #localModels = new LocalModels({
    unload: (id) => (nativeSpeechModel(id) ? this.#speech.release() : this.#localChat.unload(id)),
    onInstalledChange: () => {
      void this.#host.panel?.localModelsChanged();
      void this.#settings.show();
    },
  });
  readonly #engineChat = createEngineChatClient({
    chat: this.#localChat,
    localModels: this.#localModels,
    status: this.#status,
  });
  readonly #privacy = new GraphPrivacy({
    applyWhenIdle: (write) => this.#engineChat.updatePrivacy(write),
    onChanged: () => this.#dropGraphState(),
  });
  readonly #orchestratorSearch = new OrchestratorNoteSearch(this.#noteIndex, this.#privacy.syncToOrchestrator);
  readonly #ai = new AiMentions({
    nativeSystemPrompt: async () => {
      const { rules, text } = await this.#engineChat.instructions();
      return systemPromptWithUserInstructions(rules, text);
    },
    chat: this.#localChat,
    localModels: this.#localModels,
    noteIndex: this.#noteIndex,
    orchestratorSearch: this.#orchestratorSearch,
    syncPrivacy: this.#privacy.syncToOrchestrator,
    providers: () => this.#settings.providers,
  });
  /** Notes that jobs start from, and tasks with the tag #job. */
  readonly #jobNotes = new JobNotes({
    jobs: () => currentOrchestratorClient()?.jobs ?? null,
    syncPrivacy: this.#privacy.syncToOrchestrator,
    editingBlock: editedBlock,
  });
  readonly #prefs = prefStore(currentSettings, (patch) => {
    logseq.updateSettings(patch);
    if (patch.prefLayout) this.#panelSync.savedLayout(patch.prefLayout);
  });
  /** Tabs and chat preferences shared with the Logseq AI app. */
  readonly #panelSync: PluginPanelSync;
  readonly #settings = new SettingsSync({
    prefs: this.#prefs,
    localProviders: () => this.#engineChat.providers(),
    panel: () => this.#host.panel,
    onOrchestratorSettings: () => void this.#ai.syncOrchestratorSettings(),
  });
  /** Kept for the whole session, so an installation goes on while the panel is closed or rebuilt. */
  readonly #orchestratorService = createOrchestratorService(
    () => {
      void this.#host.panel?.providersChanged();
      void this.#settings.show();
    },
    () => this.#host.documents,
  );
  readonly #host: PanelHost;
  readonly #helperApp: HelperAppLink;
  /** Connected apps (cards, note search, renames) and the Inbox, followed while Logseq runs. */
  readonly #suggestions: Suggestions;
  readonly #channels = new OrchestratorChannels({
    suggestions: () => void this.#suggestions.refresh(),
    warn: (message, chats) => {
      if (!chats?.length) {
        void logseq.UI.showMsg(message, 'warning', { timeout: ORCHESTRATOR_WARNING_MS });
        return;
      }

      showUnsavedChats(this.#document, {
        message,
        chats,
        signal: this.#listeners.signal,
        review: async ({ id, graph }) => (await this.#host.open()).reviewUnsavedChat(id, graph),
      });
    },
    // An Orchestrator that started after Logseq must not wait for the next chat to get the lists and the default model.
    connected: () => {
      void shareAcceptedTerms(currentOrchestratorClient());
      this.#panelSync.savePreferences();
      void this.#jobNotes.graphChanged();
    },
    jobs: () => void this.#jobNotes.refresh(),
    orchestrator: currentOrchestratorClient,
    panel: () => this.#host.panel,
    open: () => void this.#host.openHere(),
    requests: {
      showsGraph: (graph) => this.#orchestratorSearch.showsGraph(graph),
      searchNotes: (request) => this.#orchestratorSearch.search(request),
      renamePage: logseqEditor.renamePage,
      editingBlock: editingState,
    },
  });
  #privacySettings: ReturnType<typeof watchNativePrivacy> | null = null;
  #keyboardSettings: ReturnType<typeof watchKeyboardSettings> | null = null;
  #stopSettings: (() => void)[] = [];
  #stopUpdateNotice: (() => void) | null = null;

  constructor(doc: Document) {
    this.#document = doc;
    protectLogseqWindow(doc, this.#listeners.signal);
    this.#suggestions = new Suggestions({
      doc,
      client: currentOrchestratorClient,
      showsGraph: (graph) => this.#orchestratorSearch.showsGraph(graph),
      badge: (count, open) => this.#host.panel?.memoryBadge(count, open),
    });
    this.#host = new PanelHost({
      doc,
      dependencies: () => this.#panelDependencies(),
      onCreated: (panel) => {
        this.#notice.attach(panel.root);
        this.#channels.replayTo(panel);
        void this.#suggestions.refresh();
      },
      onOpenHere: bringOrchestratorHere,
    });
    this.#helperApp = new HelperAppLink({
      signal: this.#listeners.signal,
      syncToOrchestrator: this.#privacy.syncToOrchestrator,
      onChange: () => this.#helperAppChanged(),
    });
    this.#panelSync = new PluginPanelSync({
      doc,
      client: currentOrchestratorClient,
      prefs: this.#prefs,
      settings: currentSettings,
      rebuild: () => void this.#host.rebuild(() => undefined),
      signal: this.#listeners.signal,
    });
  }

  get panel(): PanelHost {
    return this.#host;
  }

  /** Adds the parts of the settings page Logseq's own form cannot draw. */
  mountSettings(): void {
    watchIndexVisibility(this.#document, this.#status, this.#listeners.signal);
    // An Orchestrator that is already running gets the lists now, not only at the first chat.
    this.#privacy.syncQuietly();
    this.#privacySettings = watchNativePrivacy(this.#document, this.#privacy.settingsOptions());
    this.#keyboardSettings = watchKeyboardSettings({
      doc: this.#document,
      orchestrator: currentOrchestratorClient,
      prefs: this.#prefs,
      saveKey: (setting, text) => logseq.updateSettings({ [setting]: text }),
    });
    const setup = currentOrchestratorSetup();
    this.#stopSettings = [
      watchSystemPromptSettings({ doc: this.#document, orchestrator: currentOrchestratorClient }),
      watchMentionPrompt(this.#document, mentionPrompt, (aiPrompt) => logseq.updateSettings({ aiPrompt })),
      ...(this.#orchestratorService
        ? [
            watchOrchestratorServiceSettings(
              this.#document,
              this.#orchestratorService,
              () => void openErrorLogs(),
              setup,
            ),
          ]
        : []),
      watchHelperAppSettings({
        setup,
        doc: this.#document,
        orchestrator: currentOrchestratorClient,
        onInstalled: (installed) => this.#helperApp.setInstalled(installed),
      }),
      watchApiKeySettings(this.#document, () => apiKeySettings(() => this.#apiKeysChanged())),
      watchMcpServerSettings(this.#document, mcpServerSettings),
      watchConnectedAppsSettings(connectedAppsSettings(this.#document)),
      watchNativeModelSettings(this.#document, modelSettingsOptions(this.#status, this.#localModels, this.#noteIndex)),
    ];
  }

  async start(restorePanel = true): Promise<void> {
    this.#listeners.signal.addEventListener(
      'abort',
      orchestratorWindow.onChange(() => this.#reconnect()),
    );
    const moved = { ...movedVoiceRelease(currentSettings()), ...movedAppAccess(currentSettings()) };
    if (Object.keys(moved).length > 0) logseq.updateSettings(moved);

    void this.#orchestratorService?.refresh().catch(() => undefined);
    // An Orchestrator that is slow to answer must not hold the panel back; its next panel gets the button then.
    await Promise.race([
      this.#helperApp.check(),
      new Promise((resolve) => setTimeout(resolve, HELPER_APP_CHECK_WAIT_MS)),
    ]);
    this.#channels.start();
    this.#panelSync.start();
    startLexical(this.#notice);
    shareOpenPages(this.#document, this.#listeners.signal, () => this.#helperApp.isInstalled);
    void this.#settings.show();
    ensureSkillsPage();
    this.#stopUpdateNotice = watchOrchestratorUpdate(this.#orchestratorService);
    watchForOrchestrator(this.#listeners.signal);
    if (restorePanel && currentSettings().panelOpen) await this.#host.openHere();
  }

  stop(): void {
    this.#listeners.abort();
    clearTimeout(this.#settingsTimer);
    this.#privacySettings?.stop();
    this.#keyboardSettings?.stop();
    for (const stop of this.#stopSettings) stop();
    this.#stopUpdateNotice?.();
    lexical.stop();
    this.#noteIndex.dispose();
    this.#ai.stopNative();
    this.#jobNotes.stop();
    this.#speech.dispose();
    this.#speechGpu.dispose();
    this.#gpu.dispose();
    this.#channels.stop();
    this.#suggestions.stop();
    this.#host.destroy();
  }

  buildNoteIndex(): Promise<void> {
    return this.#noteIndex.build();
  }

  async checkGpu(): Promise<void> {
    try {
      const probe = await this.#gpu.get().probe();
      if (probe.status !== 'available') recordWarning(formatGpuProbe(probe), { source: 'gpu' });

      await logseq.UI.showMsg(formatGpuProbe(probe), probe.status === 'available' ? 'success' : 'warning');
    } catch (error) {
      const reason = errorMessage(error, GPU_CHECK_MESSAGE.unknownFailure);
      recordWarning(reason, { source: 'gpu' });
      await logseq.UI.showMsg(GPU_CHECK_MESSAGE.failed(reason), 'error');
    }
  }

  blocksChanged(blocks: readonly BlockEntity[]): void {
    const uuids = blocks
      .map((block) => block.uuid)
      .filter((uuid): uuid is string => typeof uuid === 'string' && uuid !== '');
    lexical.changed(uuids.length === blocks.length ? uuids : []);
    this.#ai.blocksChanged(blocks, uuids);
    this.#noteIndex.noteChanged(uuids);
    this.#jobNotes.noteChanged(uuids);
  }

  /** Dispose graph-specific state without switching the separate CLI integration. */
  graphChanged(): void {
    this.#suggestions.stop();
    // This window may show now what the closed one with the Orchestrator showed.
    if (orchestratorWindow.other) void orchestratorWindow.check();

    void this.#host.followRoute();
    void this.#suggestions.refresh();
    this.#ai.clearPending();
    void this.#jobNotes.graphChanged().then(() => this.#host.panel?.jobsChanged());
    this.#engineChat.graphChanged();
    this.#dropGraphState();
    ensureSkillsPage();
    this.#status.set('rag', { state: 'idle', phase: 'download', detail: NOTE_INDEX_STATUS.graphChanged });
    this.#privacySettings?.remount();
    void this.#settings.show();
    clearTimeout(this.#settingsTimer);
    this.#settingsTimer = setTimeout(() => void this.#settings.show(), SETTINGS_SECOND_REFRESH_MS);
  }

  settingsChanged(updated: PluginSettings, previous: PluginSettings): void {
    // Send only changed keys to avoid syncing all settings during a resize.
    this.#settings.apply(changedProperties(updated, previous));
    const isChanged = (key: keyof PluginSettings): boolean => updated?.[key] !== previous?.[key];

    this.#panelSync.settingsChanged((key) => isChanged(key as keyof PluginSettings));
    if (PAST_CHAT_KEYS.some(isChanged)) void this.#noteIndex.pastChatsChanged();

    // A new URL/token needs a new connection; side/size only move the panel (no chat reload).
    if (CONNECTION_KEYS.some(isChanged)) this.#reconnect();
    else if (PLACEMENT_KEYS.some(isChanged)) this.#host.place();
  }

  /** Also when the Orchestrator comes to this window or leaves it: its models and chats belong to one window. */
  #reconnect(): void {
    void this.#orchestratorService?.refresh();
    // A window that just got the Orchestrator does not know yet whether the app is installed.
    void this.#helperApp.check();
    void this.#host.rebuild(() => {
      this.#channels.start();
      void this.#settings.show();
    });
  }

  #dropGraphState(): void {
    lexical.restart();
    this.#noteIndex.drop();
    this.#ai.stopNative();
  }

  /** Keep each chat bound to its selected transport. */
  #panelDependencies(): Omit<PanelDeps, 'doc' | 'onClose'> {
    return {
      orchestrator: currentOrchestratorClient({
        prepareSend: this.#orchestratorSearch.prepareSend,
        prepareSave: this.#privacy.prepareSave,
      }),
      orchestratorSetup: currentOrchestratorSetup(),
      orchestratorControls: this.#orchestratorService,
      orchestratorProbe: currentOrchestratorProbe,
      editor: logseqEditor,
      prefs: this.#prefs,
      ...savedSettings,
      pluginEngine: this.#engineChat,
      searchNotes: (request) => this.#orchestratorSearch.search(request),
      prepareSearch: () => void this.#noteIndex.warmUp(),
      showsGraph: (graph) => this.#orchestratorSearch.showsGraph(graph),
      skills: logseqSkills,
      mcpServers: orchestratorMcpServers,
      projects: { ...logseqProjects, review: new ProjectReview(this.#noteIndex) },
      dictation: dictationPort({ session: this.#speech, localModels: this.#localModels, voice: this.#voice }),
      ...this.#helperApp.panelButton(),
    };
  }

  /** The panel is built again with or without the app button. */
  #helperAppChanged(): void {
    if (this.#helperApp.isInstalled) this.#privacy.syncQuietly();

    this.#keyboardSettings?.remount();
    void this.#host.rebuild(() => undefined);
  }

  /** A saved or removed key adds or takes away models in the lists on this page and in the panel. */
  #apiKeysChanged(): void {
    void this.#settings.show();
    void this.#host.panel?.providersChanged();
  }
}

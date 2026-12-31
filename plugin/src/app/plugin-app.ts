import { Suggestions } from '../chat/memory-suggestions/index.ts';
import { recordWarning } from '../shared/warning-log/index.ts';
import type { BlockEntity } from '@logseq/libs/dist/LSPlugin';
import { errorMessage } from '../../../core/src/shared/errors.ts';
import { changedProperties } from '../../../core/src/shared/objects.ts';
import { formatGpuProbe } from '../engine/gpu/index.ts';
import { NATIVE_CHAT_MODELS } from '../engine/gpu/native-huggingface-runtime.ts';
import { NativeHuggingFaceChat } from '../engine/native-huggingface-chat.ts';
import { nativeSpeechModel, NATIVE_SPEECH_MODELS } from '../engine/speech/speech-models.ts';
import { watchApiKeySettings } from '../settings/api-key-settings/index.ts';
import type { ApiKeySettingsOptions } from '../settings/api-key-settings/index.ts';
import { watchMcpServerSettings } from '../settings/mcp-server-settings/index.ts';
import { watchBridgeServiceSettings } from '../settings/bridge-service-card/index.ts';
import { PluginPanelSync } from './plugin-panel-sync.ts';
import { watchHelperAppSettings } from '../settings/helper-app-card/index.ts';
import { watchNativeModelSettings } from '../settings/native-model-settings/index.ts';
import type { NativeModelSettingsOptions } from '../settings/native-model-settings/types.ts';
import { watchNativePrivacy } from '../settings/native-privacy-settings/index.ts';
import { noteSearchModeForSetting } from '../settings/plugin-settings-schema/note-search-settings.ts';
import { movedVoiceRelease } from '../settings/plugin-settings-schema/voice-settings.ts';
import { prefStore } from '../settings/persisted-preferences/index.ts';
import type { PanelDeps } from '../panel/panel-shell/types.ts';
import { createLogger } from '../shared/logger.ts';
import { AiMentions } from './ai-mentions.ts';
import { BridgeChannels } from './bridge-channels.ts';
import { BridgeNoteSearch } from './bridge-note-search.ts';
import { NOTE_PIECE_CHOICE } from './note-piece-choice.ts';
import { NOTE_INDEX_STATUS } from './browser-local/browser-local-constants.ts';
import { createSpeechSession, dictationPort, voiceChoiceFromSettings } from './browser-local/dictation.ts';
import { createEngineChatClient } from './browser-local/engine-chat.ts';
import { GpuWorkerSlot } from './browser-local/gpu-worker-slot.ts';
import { LocalModels, localModelInfo } from './browser-local/local-models.ts';
import { ModelStatusBoard } from './browser-local/model-status.ts';
import { NoteIndex } from './browser-local/note-index.ts';
import { JobNotes } from './job-notes.ts';
import { shareOpenPages } from './share-open-pages.ts';
import { GraphPrivacy } from './graph-privacy.ts';
import { createLogseqBridgeClient } from './logseq-bridge-client.ts';
import { logseqEditor } from './logseq-editor-port.ts';
import {
  createBridgeService,
  currentBridgeClient,
  currentBridgeProbe,
  currentBridgeSetup,
  currentSettings,
  editedBlock,
  editingState,
  openErrorLogs,
  watchBridgeUpdate,
} from './logseq-host.ts';
import { logseqProjects } from './logseq-projects.ts';
import { ProjectReview } from './project-review.ts';
import { bridgeMcpServers, mcpServerSettings } from './bridge-mcp-servers.ts';
import { savedSettings } from './logseq-saved-settings.ts';
import { logseqSkills } from './logseq-skills.ts';
import { ensureSkillsPage } from './skills-page.ts';
import { PanelHost } from './panel-host.ts';
import { GPU_CHECK_MESSAGE, HELPER_APP_CHECK_WAIT_MS, HELPER_APP_TOGGLE_FAILED } from './plugin-entry-constants.ts';
import type { PluginSettings } from './plugin-shell-settings/index.ts';
import { SettingsSync } from './settings-sync.ts';
import { logseqTermsGate } from './terms-notice/logseq-terms-gate.ts';

const CONNECTION_KEYS = ['bridgeUrl', 'bridgeToken'] as const;
const PLACEMENT_KEYS = ['panelSide', 'panelSize', 'collapseFullActivity', 'collapseFloatingActivity'] as const;
const HELPER_CHECK_RETRY_MS = 30_000;
const SETTINGS_SECOND_REFRESH_MS = 2_000;

const nativeLog = createLogger('native');

/** The running plugin: makes its parts, connects them, and passes Logseq's events on to them. */
export class PluginApp {
  readonly #document: Document;
  readonly #listeners = new AbortController();
  #settingsTimer: ReturnType<typeof setTimeout> | undefined;
  readonly #gpu = new GpuWorkerSlot();
  /** The voice model's own worker: ending it gives all its memory back while the search models stay loaded. */
  readonly #speechGpu = new GpuWorkerSlot();
  readonly #status = new ModelStatusBoard();
  readonly #noteIndex = new NoteIndex(this.#gpu, this.#status, () =>
    noteSearchModeForSetting(currentSettings().noteSearchMode),
  );
  readonly #voice = voiceChoiceFromSettings(currentSettings);
  readonly #speech = createSpeechSession(this.#speechGpu, this.#voice);
  readonly #localChat = new NativeHuggingFaceChat({
    worker: this.#gpu.get,
    resetWorker: () => this.#gpu.reset('native Qwen requested a fresh WebGPU worker'),
    retrieve: async (query, options) => (await this.#noteIndex.forActiveGraph()).rag.context(query, options),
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
  readonly #bridgeSearch = new BridgeNoteSearch(this.#noteIndex, this.#privacy.syncToBridge);
  readonly #ai = new AiMentions({
    chat: this.#localChat,
    localModels: this.#localModels,
    noteIndex: this.#noteIndex,
    bridgeSearch: this.#bridgeSearch,
    syncPrivacy: this.#privacy.syncToBridge,
    providers: () => this.#settings.providers,
  });
  /** Notes that jobs start from, and tasks with the tag #job. */
  readonly #jobNotes = new JobNotes({
    jobs: () => currentBridgeClient()?.jobs ?? null,
    syncPrivacy: this.#privacy.syncToBridge,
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
    onBridgeSettings: () => void this.#ai.syncBridgeSettings(),
  });
  /** Kept for the whole session, so an installation goes on while the panel is closed or rebuilt. */
  readonly #bridgeService = createBridgeService(
    () => {
      void this.#host.panel?.providersChanged();
      void this.#settings.show();
    },
    () => this.#host.documents,
  );
  readonly #host: PanelHost;
  #helperInstalled = false;
  /** Connected apps (cards, note search, renames) and the Inbox, followed while Logseq runs. */
  readonly #suggestions: Suggestions;
  readonly #channels = new BridgeChannels({
    suggestions: () => void this.#suggestions.refresh(),
    // A Bridge that started after Logseq must not wait for the next chat to get the lists and the default model.
    connected: () => {
      this.#panelSync.savePreferences();
      void this.#jobNotes.graphChanged();
    },
    jobs: () => void this.#jobNotes.refresh(),
    bridge: currentBridgeClient,
    panel: () => this.#host.panel,
    open: () => void this.#host.open(),
    requests: {
      showsGraph: (graph) => this.#bridgeSearch.showsGraph(graph),
      searchNotes: (request) => this.#bridgeSearch.search(request),
      renamePage: logseqEditor.renamePage,
      editingBlock: editingState,
    },
  });
  #privacySettings: ReturnType<typeof watchNativePrivacy> | null = null;
  #stopSettings: (() => void)[] = [];
  #stopUpdateNotice: (() => void) | null = null;

  constructor(doc: Document) {
    this.#document = doc;
    this.#suggestions = new Suggestions({
      doc,
      client: currentBridgeClient,
      showsGraph: (graph) => this.#bridgeSearch.showsGraph(graph),
      badge: (count, open) => this.#host.panel?.memoryBadge(count, open),
    });
    this.#host = new PanelHost({
      doc,
      dependencies: () => this.#panelDependencies(),
      onCreated: (panel) => {
        this.#channels.replayTo(panel);
        void this.#suggestions.refresh();
      },
      acceptTerms: logseqTermsGate(),
    });
    this.#panelSync = new PluginPanelSync({
      doc,
      client: currentBridgeClient,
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
    // Electron turns an occluded/minimized macOS window into a hidden document.
    // The plugin cannot change that host-wide policy, but this makes any host
    // throttling obvious in the console without exposing graph text.
    this.#document.addEventListener('visibilitychange', () => this.#logIndexVisibility(), {
      signal: this.#listeners.signal,
    });
    // A Bridge that is already running gets the lists now, not only at the first chat.
    this.#privacy.syncQuietly();
    this.#privacySettings = watchNativePrivacy(this.#document, this.#privacy.settingsOptions());
    this.#stopSettings = [
      ...(this.#bridgeService
        ? [watchBridgeServiceSettings(this.#document, this.#bridgeService, () => void openErrorLogs())]
        : []),
      watchHelperAppSettings({
        doc: this.#document,
        bridge: currentBridgeClient,
        onInstalled: (installed) => this.#helperAppInstalled(installed),
      }),
      watchApiKeySettings(this.#document, () => this.#apiKeyOptions()),
      watchMcpServerSettings(this.#document, mcpServerSettings),
      watchNativeModelSettings(this.#document, this.#modelSettingsOptions()),
    ];
  }

  async start(): Promise<void> {
    const voiceRelease = movedVoiceRelease(currentSettings());
    if (voiceRelease) logseq.updateSettings(voiceRelease);

    void this.#bridgeService?.refresh().catch(() => undefined);
    // A Bridge that is slow to answer must not hold the panel back; its next panel gets the button then.
    await Promise.race([
      this.#checkHelperApp(),
      new Promise((resolve) => setTimeout(resolve, HELPER_APP_CHECK_WAIT_MS)),
    ]);
    this.#channels.start();
    this.#panelSync.start();
    shareOpenPages(this.#document, this.#listeners.signal, () => this.#helperInstalled);
    void this.#settings.show();
    ensureSkillsPage();
    this.#stopUpdateNotice = watchBridgeUpdate(this.#bridgeService);
    if (currentSettings().panelOpen) await this.#host.open();
  }

  stop(): void {
    this.#listeners.abort();
    clearTimeout(this.#settingsTimer);
    this.#privacySettings?.stop();
    for (const stop of this.#stopSettings) stop();
    this.#stopUpdateNotice?.();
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
    this.#ai.blocksChanged(blocks, uuids);
    this.#noteIndex.noteChanged(uuids);
    this.#jobNotes.noteChanged(uuids);
  }

  /**
   * Native graph state follows Logseq's graph boundary; the Bridge remains a
   * separate explicit CLI/MCP integration and is never selected here.
   */
  graphChanged(): void {
    this.#suggestions.stop();
    void this.#host.followRoute();
    void this.#suggestions.refresh();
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
    // Logseq passes the whole settings object on every change, including each resize step of the
    // panel; only the keys that changed may reach the Bridge, or every resize re-sends all of them.
    this.#settings.apply(changedProperties(updated, previous));
    const isChanged = (key: keyof PluginSettings): boolean => updated?.[key] !== previous?.[key];
    this.#noteIndex.settingsChanged(isChanged);

    this.#panelSync.settingsChanged((key) => isChanged(key as keyof PluginSettings));

    // A new URL/token needs a new connection; side/size only move the panel (no chat reload).
    if (CONNECTION_KEYS.some(isChanged)) {
      void this.#host.rebuild(() => {
        this.#channels.start();
        void this.#settings.show();
      });
    } else if (PLACEMENT_KEYS.some(isChanged)) this.#host.place();
  }

  #dropGraphState(): void {
    this.#noteIndex.drop();
    this.#ai.stopNative();
  }

  #logIndexVisibility(): void {
    const { state, detail } = this.#status.current.rag;
    if (state === 'working') nativeLog.info('rag:visibility', { state: this.#document.visibilityState, detail });
  }

  /**
   * Native models and the optional CLI Bridge coexist in one model picker. The
   * panel keeps each chat bound to the chosen transport.
   */
  #panelDependencies(): Omit<PanelDeps, 'doc' | 'onClose'> {
    return {
      bridge: createLogseqBridgeClient(currentSettings(), {
        prepareSend: this.#bridgeSearch.prepareSend,
        prepareSave: this.#privacy.prepareSave,
      }),
      bridgeSetup: currentBridgeSetup(),
      bridgeControls: this.#bridgeService,
      bridgeProbe: currentBridgeProbe,
      editor: logseqEditor,
      prefs: this.#prefs,
      ...savedSettings,
      pluginEngine: this.#engineChat,
      searchNotes: (request) => this.#bridgeSearch.search(request),
      prepareSearch: () => void this.#noteIndex.warmUp(),
      showsGraph: (graph) => this.#bridgeSearch.showsGraph(graph),
      skills: logseqSkills,
      mcpServers: bridgeMcpServers,
      projects: { ...logseqProjects, review: new ProjectReview(this.#noteIndex) },
      dictation: dictationPort({ session: this.#speech, localModels: this.#localModels, voice: this.#voice }),
      ...(this.#helperInstalled ? { appMove: { action: 'toApp', onClick: () => void this.#toggleHelperApp() } } : {}),
    };
  }

  /** Whether the Logseq AI app is installed; asked once at start, so the next panel shows its button. */
  async #checkHelperApp(): Promise<void> {
    const overview = await currentBridgeClient()
      ?.helperStatus()
      .catch(() => null);
    if (this.#listeners.signal.aborted) return;

    if (!overview) {
      // The Bridge can still be starting when Logseq loads the plugin.
      setTimeout(() => {
        if (!this.#listeners.signal.aborted) void this.#checkHelperApp();
      }, HELPER_CHECK_RETRY_MS);
      return;
    }

    this.#helperInstalled = overview.installed;
    if (overview.installed) this.#privacy.syncQuietly();
  }

  /** An install or removal on the settings page: the panel is built again with or without the app button. */
  #helperAppInstalled(installed: boolean): void {
    if (installed === this.#helperInstalled) return;

    this.#helperInstalled = installed;
    void this.#host.rebuild(() => undefined);
  }

  async #toggleHelperApp(): Promise<void> {
    try {
      await currentBridgeClient()?.toggleHelper();
    } catch (error) {
      await logseq.UI.showMsg(errorMessage(error, HELPER_APP_TOGGLE_FAILED), 'warning');
    }
  }

  /** API keys go straight to the Bridge, which keeps them in the system's password store; Logseq's settings never hold one. */
  #apiKeyOptions(): ApiKeySettingsOptions {
    const bridge = currentBridgeClient();

    const change = async <Keys>(send: (() => Promise<Keys>) | undefined): Promise<Keys> => {
      if (!send) throw new Error('The Bridge is not set up.');

      const keys = await send();
      // The provider's models join or leave the model lists on this page and in the panel.
      void this.#settings.show();
      void this.#host.panel?.providersChanged();
      return keys;
    };

    return {
      list: bridge && (() => bridge.apiKeys()),
      save: (provider, key) => change(bridge ? () => bridge.saveApiKey(provider, key) : undefined),
      remove: (provider) => change(bridge ? () => bridge.removeApiKey(provider) : undefined),
      openLink: logseqEditor.openExternal,
    };
  }

  #modelSettingsOptions(): NativeModelSettingsOptions {
    return {
      subscribe: (listener) => this.#status.subscribe(listener),
      models: NATIVE_CHAT_MODELS.map(localModelInfo),
      speechModels: NATIVE_SPEECH_MODELS.map(localModelInfo),
      subscribeModels: (listener) => this.#localModels.subscribe(listener),
      install: (id) => this.#localModels.install(id),
      cancel: (id) => this.#localModels.cancelInstall(id),
      remove: (id) => this.#localModels.remove(id),
      buildRag: () => this.#noteIndex.build(),
      reinstallRag: () => this.#noteIndex.reinstallModel(),
      notePieces: NOTE_PIECE_CHOICE,
    };
  }
}

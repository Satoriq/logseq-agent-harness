import { applyActivityDefault } from '../../../plugin/src/chat/chat-view/activity-disclosure.ts';
import type { BridgeSetupCommands, BridgeSetupPlatform } from '../../../plugin/src/app/bridge-setup.ts';
import type { BridgeProbe } from '../../../plugin/src/app/logseq-bridge-client.ts';
import {
  PANEL_MOUNT_ID,
  PANEL_MOUNT_ROLE,
  PANEL_MOUNT_TEXT,
} from '../../../plugin/src/app/panel-mount/panel-mount-constants.ts';
import { POPOUT_CLASS } from '../../../plugin/src/app/popout-mount/popout-mount-constants.ts';
import type { ProjectsPort } from '../../../plugin/src/chat/project-picker/types.ts';
import type { SkillsPort } from '../../../plugin/src/chat/skill-picker/types.ts';
import type { EditorPort } from '../../../plugin/src/contracts/plugin-contracts.ts';
import { Panel } from '../../../plugin/src/panel/panel-shell/index.ts';
import { createElement, DOM_ATTRIBUTE } from '../../../plugin/src/shared/dom/element.ts';
import {
  ErrorReports,
  startErrorReports,
  watchUncaughtErrors,
} from '../../../plugin/src/shared/error-reports/index.ts';
import { sharedRead } from '../../../plugin/src/shared/shared-read.ts';
import { BridgeClient } from '../../../plugin/src/transport/bridge-client/index.ts';
import type { CombinationPress, HelperWindowApi, HelperWindowConfig } from '../shared/helper-api.ts';
import { LayoutSync } from '../../../plugin/src/workspace/panel-sync/index.ts';
import { HELPER_WINDOW_TEXT } from './helper-renderer-constants.ts';
import { preferencesIn, takeSharedState } from './helper-preferences.ts';
import { ShortcutCombination } from './shortcut-combination.ts';
import { AppWindowMenu } from './window-menu.ts';
import { createVoiceServices } from './voice-services.ts';
import { prepareWindow } from './window-theme.ts';

const PROBE_TIMEOUT_MS = 3_000;
const HEALTH_PATH = '/v1/health';
const SETUP_PLATFORM: Readonly<Record<string, BridgeSetupPlatform>> = {
  darwin: 'macos',
  win32: 'windows',
  linux: 'linux',
};

/** Pages and blocks live in Logseq: links to them open Logseq; the window changes nothing there. */
function editorFor(api: HelperWindowApi, bridge: BridgeClient | null): EditorPort {
  // A send reads both sources together. Share the same snapshot, without caching across sends.
  const pages = sharedRead(async () => bridge?.pageContext());
  return {
    openPage: () => api.openLogseq(),
    openBlock: () => api.openLogseq(),
    renamePage: () => Promise.reject(new Error(HELPER_WINDOW_TEXT.renameInLogseq)),
    openExternal: (url) => api.openExternal(url),
    openPluginSettings: () => api.openLogseq(),
    currentPage: async () => {
      const refs = await pages();
      return refs?.main ? { uuid: refs.main, title: HELPER_WINDOW_TEXT.currentPage, kind: 'page' } : null;
    },
    rightSidebarPages: async () =>
      (await pages())?.sidebar.map((page, index) => ({
        ...page,
        title: `Sidebar page ${index + 1}`,
      })) ?? [],
  };
}

/** The page itself is in Logseq, so this window lists the skills and leaves making them to Logseq. */
function skillsFor(api: HelperWindowApi, bridge: BridgeClient): SkillsPort {
  return { list: () => bridge.skills(), openPage: () => api.openLogseq() };
}

/** Like the skills: projects are made in Logseq, and this window only offers them. */
function projectsFor(api: HelperWindowApi, bridge: BridgeClient): ProjectsPort {
  return { list: sharedRead(() => bridge.projects.list()), openProject: () => api.openLogseq() };
}

/** The Bridge is set up from Logseq; this window only says so. */
function bridgeSetupFor(config: HelperWindowConfig): BridgeSetupCommands {
  return {
    platform: SETUP_PLATFORM[config.platform] ?? 'unknown',
    terminal: '',
    install: null,
    uninstall: null,
    reason: HELPER_WINDOW_TEXT.noBridgeSetup,
  };
}

async function probeBridge(bridgeUrl: string): Promise<BridgeProbe> {
  try {
    const response = await fetch(`${bridgeUrl}${HEALTH_PATH}`, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    return { state: response.ok ? 'online' : 'offline', url: bridgeUrl };
  } catch {
    return { state: 'offline', url: bridgeUrl };
  }
}

function createRoot(doc: Document): HTMLDivElement {
  return createElement(doc, 'div', {
    id: PANEL_MOUNT_ID,
    className: POPOUT_CLASS.panel,
    attributes: {
      [DOM_ATTRIBUTE.role]: PANEL_MOUNT_ROLE.landmark,
      [DOM_ATTRIBUTE.ariaLabel]: PANEL_MOUNT_TEXT.landmark,
    },
  });
}

export type HelperPanelOptions = { doc: Document; api: HelperWindowApi; storage: Storage };

/**
 * The chat panel, as in Logseq, in the helper's own window. It reaches the Bridge with the helper's token,
 * which reaches only its chats; it has no Logseq editor, browser-local chat or note index. Its tabs follow the
 * panel in Logseq, and Logseq's chat preferences apply here: both are taken when the window shows.
 */
export class HelperPanel {
  readonly #options: HelperPanelOptions;
  readonly #root: HTMLDivElement;
  readonly #config: HelperWindowConfig;
  readonly #bridge: BridgeClient | null;
  readonly #voice = createVoiceServices();
  readonly #layout: LayoutSync;
  readonly #windowMenu: AppWindowMenu;
  readonly #combination: ShortcutCombination;
  #panel: Panel | null = null;
  #graph: string | undefined;
  /** One at a time: the window's show and its focus both ask for a refresh. */
  #refreshing: Promise<void> = Promise.resolve();

  private constructor(options: HelperPanelOptions, config: HelperWindowConfig) {
    this.#options = options;
    this.#config = config;
    this.#bridge = config.token
      ? new BridgeClient({
          baseUrl: config.bridgeUrl,
          token: config.token,
        })
      : null;
    startErrorReports(new ErrorReports(() => this.#bridge?.errorLog ?? null));
    watchUncaughtErrors(globalThis);
    this.#layout = new LayoutSync(() => this.#bridge, 'app');
    this.#windowMenu = new AppWindowMenu(this.#bridge, options.api.pin);
    this.#combination = new ShortcutCombination({
      chat: () => this.#panel?.microphone.chat ?? null,
      hide: () => options.api.hide(),
    });
    this.#root = createRoot(options.doc);
  }

  static async mount(options: HelperPanelOptions): Promise<HelperPanel> {
    prepareWindow(options.doc, [POPOUT_CLASS.window]);
    const helper = new HelperPanel(options, await options.api.config());
    options.doc.body.append(helper.#root);
    await helper.#takeSharedState();
    await helper.#build();
    return helper;
  }

  shown(): Promise<void> {
    this.#combination.restart();
    return this.refresh();
  }

  /** The window was shown or got focus: Logseq may have changed the tabs or preferences since. */
  refresh(): Promise<void> {
    this.#refreshing = this.#refreshing.then(() => this.#refresh()).catch(() => undefined);
    return this.#refreshing;
  }

  /** The voice shortcut. A refresh that is under way may still replace the panel, and its mic with it. */
  async toggleMicrophone(): Promise<void> {
    await this.#refreshing;
    void this.#panel?.microphone.toggle();
  }

  /** The main shortcut, with the combination on. The panel is brought up to date first, as after a focus. */
  async continueCombination(press: CombinationPress): Promise<void> {
    await this.#combination.press(press, () => this.refresh());
  }

  async #refresh(): Promise<void> {
    // A new panel would cut off the recording; the next refresh takes the changes.
    if (this.#panel?.microphone.isOn) return;

    if (await this.#takeSharedState()) {
      await this.#build();
    } else {
      await this.#panel?.refreshWindow();
    }

    this.#panel?.setCurrentPage(
      await editorFor(this.#options.api, this.#bridge)
        .currentPage()
        .catch(() => null),
    );
    this.#panel?.focus();
  }

  async #takeSharedState(): Promise<boolean> {
    const [state, settings] = await Promise.all([
      this.#bridge?.panelState().catch(() => null),
      this.#bridge?.settings().catch(() => null),
    ]);
    this.#graph = settings?.graph ?? undefined;
    if (!state) return false;

    return takeSharedState(this.#options.storage, {
      preferences: state.preferences,
      layout: this.#layout.newerLayout(state),
    });
  }

  async #build(): Promise<void> {
    await this.#windowMenu.load();
    const drafts = this.#panel?.drafts() ?? new Map();
    this.#panel?.destroy();
    const { doc, api, storage } = this.#options;
    const editor = editorFor(api, this.#bridge);
    const prefs = preferencesIn(storage, (layout) => this.#layout.save(layout));
    applyActivityDefault(this.#root, true, prefs.get());
    const panel = new Panel(
      { root: this.#root, floating: null },
      {
        doc,
        drafts,
        bridge: this.#bridge,
        bridgeSetup: bridgeSetupFor(this.#config),
        bridgeProbe: () => probeBridge(this.#config.bridgeUrl),
        editor,
        prefs,
        showsGraph: async (name) => this.#graph === name,
        dictation: this.#voice.dictation,
        ...(this.#bridge ? { skills: skillsFor(api, this.#bridge), projects: projectsFor(api, this.#bridge) } : {}),
        onClose: () => api.hide(),
        headControls: this.#windowMenu.controls,
      },
    );
    this.#panel = panel;
    panel.setCurrentPage(await editor.currentPage().catch(() => null));
    await panel.start();
  }
}

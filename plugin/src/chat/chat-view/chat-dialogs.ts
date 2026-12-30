import { PANEL_ROOT_SELECTOR } from '../../shared/dom/panel-root-constants.ts';
import type { SearchModes } from '../../settings/search-modes/index.ts';
import type { BridgeClient } from '../../transport/bridge-client/index.ts';
import { openChatInstructions } from '../chat-options-dialog.ts';
import { VOICE_INPUT_GUIDE_URL } from '../dictation-button/dictation-button-constants.ts';
import { openEngineControlDialog } from '../engine-control-dialog.ts';
import { openSearchSettingsDialog } from '../search-settings-dialog/index.ts';
import { openJournalSummariesDialog } from '../journal-summaries-dialog/index.ts';
import { openPinnedAnswersDialog } from '../pinned-answers-dialog/index.ts';
import type { ModelControls } from '../model-controls/index.ts';
import { engineLabel } from '../model-controls/model-controls-view.ts';
import type { ComposerOptions } from './composer.ts';
import { bridgeModel } from './project-options.ts';
import type { ViewServices, ViewCallbacks } from './types.ts';

type BridgeServices = Pick<ViewServices, 'bridge' | 'bridgeService' | 'engine'>;
type DialogDependencies = BridgeServices &
  Pick<
    ViewServices,
    'doc' | 'editor' | 'prefs' | 'providers' | 'pluginEngine' | 'bridgeControls' | 'routeForProvider'
  > & {
    callbacks: Pick<ViewCallbacks, 'onBridgeRestart' | 'onPins' | 'onPrefs' | 'onSummaries'>;
  };

const ENGINE_LABEL_PREFIX = /^Engine: /u;

/** The real Bridge, even in a browser-local tab whose own client is the plugin engine. */
export function bridgeServiceOf({ bridge, bridgeService, engine }: BridgeServices): BridgeClient | null {
  return bridgeService ?? (engine === 'plugin' ? null : bridge);
}

/** Voice input for the chat at `root`, or null when the panel has none. */
export function dictationFor(
  dependencies: BridgeServices & Pick<ViewServices, 'dictation' | 'bridgeSetup' | 'editor'>,
  root: HTMLElement,
): ComposerOptions['dictation'] {
  const { dictation: port, bridgeSetup, editor } = dependencies;
  if (!port) return null;

  const microphoneHelp = {
    system: bridgeSetup.platform,
    launcherCommand: bridgeSetup.microphoneLauncher ?? null,
    bridge: () => bridgeServiceOf(dependencies),
    openGuide: () => editor.openExternal(VOICE_INPUT_GUIDE_URL),
    host: () => root.closest<HTMLElement>(PANEL_ROOT_SELECTOR),
  };
  return { port, microphoneHelp };
}

/** The windows a chat opens over the panel. Each does nothing while the chat is in no panel. */
export class ChatDialogs {
  readonly #root: HTMLElement;
  readonly #dependencies: DialogDependencies;
  readonly #controls: ModelControls;

  constructor(root: HTMLElement, dependencies: DialogDependencies, controls: ModelControls) {
    this.#root = root;
    this.#dependencies = dependencies;
    this.#controls = controls;
  }

  get #host(): HTMLElement | null {
    return this.#root.closest<HTMLElement>(PANEL_ROOT_SELECTOR);
  }

  openInstructions(): void {
    const host = this.#host;
    if (!host) return;

    openChatInstructions({
      doc: this.#dependencies.doc,
      host,
      value: this.#controls.chatOptions,
      apply: (options) => this.#controls.setChatOptions(options),
    });
  }

  openSearchSettings(): void {
    const host = this.#host;
    const controls = this.#controls;
    const { search } = controls;
    if (!host || !search) return;

    const { doc, editor, prefs, callbacks } = this.#dependencies;
    // The Logseq AI app shows the modes that Logseq shared, so only Logseq can change them.
    const isInLogseq = editor.openGoals !== undefined;

    const saveModes = (searchModes: SearchModes): void => {
      prefs.set({ searchModes });
      callbacks.onPrefs();
    };

    openSearchSettingsDialog({
      providers: this.#dependencies
        .providers()
        .filter(({ id }) => this.#dependencies.routeForProvider?.(id) !== 'plugin'),
      ...{ doc, host },
      modes: () => controls.searchModes,
      web: () => controls.webSearch,
      setWeb: (web) => controls.setChatOptions({ ...controls.chatOptions, web }),
      saveModes: isInLogseq ? saveModes : null,
      search: () => controls.search ?? search,
      setSearch: (changed) => controls.setSearch(changed),
      prompts: bridgeServiceOf(this.#dependencies),
    });
  }

  openEngineControls(): void {
    const host = this.#host;
    if (!host) return;

    const { choice, modelInfo, providerId } = this.#controls;
    const { doc, engine, pluginEngine, bridgeControls, callbacks } = this.#dependencies;
    const isBrowserLocal = engine === 'plugin';
    openEngineControlDialog({
      doc,
      host,
      current: engineLabel(isBrowserLocal, providerId).replace(ENGINE_LABEL_PREFIX, ''),
      nativeQwen: pluginEngine,
      ...(isBrowserLocal && choice ? { nativeModel: choice.model, nativeModelLabel: modelInfo?.label } : {}),
      bridge: bridgeServiceOf(this.#dependencies),
      service: bridgeControls,
      onProvidersChanged: callbacks.onBridgeRestart,
    });
  }

  openPinnedAnswers(ask: (question: string) => void): void {
    const host = this.#host;
    const { doc, bridge, editor, callbacks } = this.#dependencies;
    if (!host || !bridge) return;

    openPinnedAnswersDialog({
      ...{ doc, host, port: bridge.pins, ask, openBlock: editor.openBlock },
      onChange: (pins) => callbacks.onPins?.(pins),
    });
  }

  openJournalSummaries(): void {
    const host = this.#host;
    const { doc, bridge, editor, callbacks } = this.#dependencies;
    if (!host || !bridge) return;

    openJournalSummariesDialog({
      ...{ doc, host, port: bridge.journalSummaries, openBlock: editor.openBlock },
      model: bridgeModel(this.#controls, this.#dependencies),
      onChange: (state) => callbacks.onSummaries?.(state),
    });
  }
}

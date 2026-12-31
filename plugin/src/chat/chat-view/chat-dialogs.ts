import { PANEL_ROOT_SELECTOR } from '../../shared/dom/panel-root-constants.ts';
import type { SearchModes } from '../../settings/search-modes/index.ts';
import type { OrchestratorClient } from '../../transport/orchestrator-client/index.ts';
import { openChatInstructions } from '../chat-options-dialog.ts';
import { VOICE_INPUT_GUIDE_URL } from '../dictation-button/dictation-button-constants.ts';
import { openEngineControlDialog } from '../engine-control-dialog.ts';
import { openSearchSettingsDialog } from '../search-settings-dialog/index.ts';
import { openJournalSummariesDialog } from '../journal-summaries-dialog/index.ts';
import { openPinnedAnswersDialog } from '../pinned-answers-dialog/index.ts';
import type { ModelControls } from '../model-controls/index.ts';
import { engineLabel } from '../model-controls/model-controls-view.ts';
import type { ComposerOptions } from './composer.ts';
import { orchestratorModel } from './project-options.ts';
import type { ViewServices, ViewCallbacks } from './types.ts';

type OrchestratorServices = Pick<ViewServices, 'orchestrator' | 'orchestratorService' | 'engine'>;
type DialogDependencies = OrchestratorServices &
  Pick<
    ViewServices,
    'doc' | 'editor' | 'prefs' | 'providers' | 'pluginEngine' | 'orchestratorControls' | 'routeForProvider'
  > & {
    callbacks: Pick<ViewCallbacks, 'onOrchestratorRestart' | 'onPins' | 'onPrefs' | 'onSummaries'>;
  };

const ENGINE_LABEL_PREFIX = /^Engine: /u;

/** The real Orchestrator, even in a browser-local tab whose own client is the plugin engine. */
export function orchestratorServiceOf({
  orchestrator,
  orchestratorService,
  engine,
}: OrchestratorServices): OrchestratorClient | null {
  return orchestratorService ?? (engine === 'plugin' ? null : orchestrator);
}

/** Voice input for the chat at `root`, or null when the panel has none. */
export function dictationFor(
  dependencies: OrchestratorServices & Pick<ViewServices, 'dictation' | 'orchestratorSetup' | 'editor'>,
  root: HTMLElement,
): ComposerOptions['dictation'] {
  const { dictation: port, orchestratorSetup, editor } = dependencies;
  if (!port) return null;

  const microphoneHelp = {
    system: orchestratorSetup.platform,
    launcherCommand: orchestratorSetup.microphoneLauncher ?? null,
    orchestrator: () => orchestratorServiceOf(dependencies),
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
      prompts: orchestratorServiceOf(this.#dependencies),
    });
  }

  openEngineControls(): void {
    const host = this.#host;
    if (!host) return;

    const { choice, modelInfo, providerId } = this.#controls;
    const { doc, engine, pluginEngine, orchestratorControls, callbacks } = this.#dependencies;
    const isBrowserLocal = engine === 'plugin';
    openEngineControlDialog({
      doc,
      host,
      current: engineLabel(isBrowserLocal, providerId).replace(ENGINE_LABEL_PREFIX, ''),
      nativeQwen: pluginEngine,
      ...(isBrowserLocal && choice ? { nativeModel: choice.model, nativeModelLabel: modelInfo?.label } : {}),
      orchestrator: orchestratorServiceOf(this.#dependencies),
      service: orchestratorControls,
      onProvidersChanged: callbacks.onOrchestratorRestart,
    });
  }

  openPinnedAnswers(ask: (question: string) => void): void {
    const host = this.#host;
    const { doc, orchestrator, editor, callbacks } = this.#dependencies;
    if (!host || !orchestrator) return;

    openPinnedAnswersDialog({
      ...{ doc, host, port: orchestrator.pins, ask, openBlock: editor.openBlock },
      onChange: (pins) => callbacks.onPins?.(pins),
    });
  }

  openJournalSummaries(): void {
    const host = this.#host;
    const { doc, orchestrator, editor, callbacks } = this.#dependencies;
    if (!host || !orchestrator) return;

    openJournalSummariesDialog({
      ...{ doc, host, port: orchestrator.journalSummaries, openBlock: editor.openBlock },
      model: orchestratorModel(this.#controls, this.#dependencies),
      onChange: (state) => callbacks.onSummaries?.(state),
    });
  }
}

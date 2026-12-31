import { errorMessage } from '../../../core/src/shared/errors.ts';
import type { PanelWindowMove } from '../panel/panel-shell/panel-head.ts';
import { orchestratorWindow, currentOrchestratorClient } from './logseq-host.ts';
import { HELPER_APP_TOGGLE_FAILED } from './plugin-entry-constants.ts';

const CHECK_RETRY_MS = 30_000;

export type HelperAppLinkOptions = {
  signal: AbortSignal;
  /** Sends this window's graph and privacy lists. Throws when the Orchestrator can't take them. */
  syncToOrchestrator: () => Promise<void>;
  /** The app was installed or removed, so the panel gains or loses its button. */
  onChange: () => void;
};

/** The Logseq AI app as the panel knows it: whether it is installed, and the button that opens it. */
export class HelperAppLink {
  readonly #options: HelperAppLinkOptions;
  #isInstalled = false;
  #retry: ReturnType<typeof setTimeout> | undefined;

  constructor(options: HelperAppLinkOptions) {
    this.#options = options;
    options.signal.addEventListener('abort', () => clearTimeout(this.#retry));
  }

  get isInstalled(): boolean {
    return this.#isInstalled;
  }

  /** Asks the Orchestrator, and again later while there is none: it can still be starting when Logseq loads the plugin. */
  async check(): Promise<void> {
    clearTimeout(this.#retry);
    const overview = await currentOrchestratorClient()
      ?.helperStatus()
      .catch(() => null);
    if (this.#options.signal.aborted) return;

    if (overview) {
      this.setInstalled(overview.installed);
      return;
    }

    clearTimeout(this.#retry);
    this.#retry = setTimeout(() => void this.check(), CHECK_RETRY_MS);
  }

  setInstalled(isInstalled: boolean): void {
    if (isInstalled === this.#isInstalled) return;

    this.#isInstalled = isInstalled;
    this.#options.onChange();
  }

  panelButton(): { appMove?: PanelWindowMove } {
    return this.#isInstalled ? { appMove: { action: 'toApp', onClick: () => void this.toggle() } } : {};
  }

  /** The app works with the graph of the window that opened it, so the Orchestrator comes here before the app shows. */
  async toggle(): Promise<void> {
    try {
      await orchestratorWindow.take();
      await this.#options.syncToOrchestrator();
      await currentOrchestratorClient()?.toggleHelper();
    } catch (error) {
      await logseq.UI.showMsg(errorMessage(error, HELPER_APP_TOGGLE_FAILED), 'warning');
    }
  }
}

import { DEFAULT_HELPER_SETTINGS } from '../../../core/src/contracts/helper-app.ts';
import type { HelperSettings } from '../../../core/src/contracts/helper-app.ts';
import { windowSettingsMenu } from '../../../plugin/src/panel/floating-panel/buttons.ts';
import type { WindowSettingsPort } from '../../../plugin/src/panel/floating-panel/buttons.ts';
import type { PanelHeadControls } from '../../../plugin/src/panel/panel-shell/panel-head.ts';
import type { OrchestratorClient } from '../../../plugin/src/transport/orchestrator-client/index.ts';
import { APP_MENU_TEXT } from './helper-renderer-constants.ts';

type WindowClient = Pick<OrchestratorClient, 'helperWindowSettings' | 'saveHelperWindowSettings'>;

function stateOf(settings: HelperSettings): WindowSettingsPort['state'] {
  return {
    pinned: settings.alwaysOnTop !== false,
    opacity: settings.idleOpacity ?? DEFAULT_HELPER_SETTINGS.idleOpacity,
  };
}

/** The app applies pinning immediately and saves it through the Orchestrator. */
export class AppWindowMenu implements WindowSettingsPort {
  readonly #orchestrator: WindowClient | null;
  #state = stateOf(DEFAULT_HELPER_SETTINGS);

  readonly #pin: (pinned: boolean) => void;
  #saving = Promise.resolve();

  constructor(orchestrator: WindowClient | null, pin: (pinned: boolean) => void) {
    this.#pin = pin;
    this.#orchestrator = orchestrator;
  }

  get state(): WindowSettingsPort['state'] {
    return this.#state;
  }

  /** Reads them again, since the panel in Logseq can change them too. */
  async load(): Promise<void> {
    await this.#saving;
    const settings = await this.#orchestrator?.helperWindowSettings().catch(() => null);
    if (settings) this.#state = stateOf(settings);
  }

  configure({ pinned, opacity }: Partial<WindowSettingsPort['state']>): void {
    if (pinned === undefined && opacity === undefined) return;

    const change = {
      ...(pinned === undefined ? {} : { alwaysOnTop: pinned }),
      ...(opacity === undefined ? {} : { idleOpacity: opacity }),
    };
    this.#state = { ...this.#state, pinned: pinned ?? this.#state.pinned, opacity: opacity ?? this.#state.opacity };
    if (pinned !== undefined) this.#pin(pinned);

    // Apply immediately even while the Orchestrator reconnects. Serialize rapid clicks.
    this.#saving = this.#saving.then(async () => {
      try {
        await this.#orchestrator?.saveHelperWindowSettings(change);
      } catch {
        console.warn('Window settings could not be saved. Update or reconnect the Orchestrator to save it.');
      }
    });
  }

  readonly controls: PanelHeadControls = (head, signal) =>
    windowSettingsMenu(head, this, { text: APP_MENU_TEXT, signal });
}

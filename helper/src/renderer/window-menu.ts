import { DEFAULT_HELPER_SETTINGS } from '../../../core/src/contracts/helper-app.ts';
import type { HelperSettings } from '../../../core/src/contracts/helper-app.ts';
import { windowSettingsMenu } from '../../../plugin/src/panel/floating-panel/buttons.ts';
import type { WindowSettingsPort } from '../../../plugin/src/panel/floating-panel/buttons.ts';
import type { PanelHeadControls } from '../../../plugin/src/panel/panel-shell/panel-head.ts';
import type { BridgeClient } from '../../../plugin/src/transport/bridge-client/index.ts';
import { APP_MENU_TEXT } from './helper-renderer-constants.ts';

type WindowClient = Pick<BridgeClient, 'helperWindowSettings' | 'saveHelperWindowSettings'>;

function stateOf(settings: HelperSettings): WindowSettingsPort['state'] {
  return { pinned: settings.alwaysOnTop !== false };
}

/** The app applies pinning immediately and saves it through the Bridge. */
export class AppWindowMenu implements WindowSettingsPort {
  readonly #bridge: WindowClient | null;
  #state = stateOf(DEFAULT_HELPER_SETTINGS);

  readonly #pin: (pinned: boolean) => void;
  #saving = Promise.resolve();

  constructor(bridge: WindowClient | null, pin: (pinned: boolean) => void) {
    this.#pin = pin;
    this.#bridge = bridge;
  }

  get state(): WindowSettingsPort['state'] {
    return this.#state;
  }

  /** Reads them again, since the panel in Logseq can change them too. */
  async load(): Promise<void> {
    await this.#saving;
    const settings = await this.#bridge?.helperWindowSettings().catch(() => null);
    if (settings) this.#state = stateOf(settings);
  }

  configure({ pinned }: Partial<{ pinned: boolean }>): void {
    if (pinned === undefined) return;

    this.#state = { pinned };
    this.#pin(pinned);
    // Apply immediately even while the Bridge reconnects. Serialize rapid clicks.
    this.#saving = this.#saving.then(async () => {
      try {
        await this.#bridge?.saveHelperWindowSettings({ alwaysOnTop: pinned });
      } catch {
        console.warn('Window pinning changed for this session. Update or reconnect the Bridge to save it.');
      }
    });
  }

  readonly controls: PanelHeadControls = (head, signal) =>
    windowSettingsMenu(head, this, { text: APP_MENU_TEXT, signal });
}

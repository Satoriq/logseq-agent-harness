import { parseSharedPreferences, SHARED_PREFERENCE_KEYS } from '../../../core/src/contracts/panel-state.ts';
import type { PrefStore } from '../settings/persisted-preferences/types.ts';
import { LayoutSync, withLocalTabs } from '../workspace/panel-sync/index.ts';
import type { PanelStateClient } from '../workspace/panel-sync/index.ts';

export type PluginPanelSyncOptions = {
  /** Logseq's page: its window getting focus is when the app's changes are taken. */
  doc: Document;
  client: () => PanelStateClient | null;
  prefs: PrefStore;
  /** Logseq's stored plugin settings, under their own names. */
  settings: () => object;
  /** Builds the panel again from the preferences, keeping its drafts. */
  rebuild: () => void;
  signal: AbortSignal;
};

/**
 * The panel in Logseq's side of the sharing with the Logseq AI app: its chat preferences go to the Orchestrator
 * (the app follows them), and its tabs go both ways. Browser-local tabs stay in Logseq.
 */
export class PluginPanelSync {
  readonly #options: PluginPanelSyncOptions;
  readonly #layout: LayoutSync;

  constructor(options: PluginPanelSyncOptions) {
    this.#options = options;
    this.#layout = new LayoutSync(options.client, 'plugin');
  }

  start(): void {
    const { doc, signal } = this.#options;
    doc.defaultView?.addEventListener('focus', () => void this.takeNewerLayout(), { signal });
    signal.addEventListener('abort', () => this.#layout.stop(), { once: true });
    this.savePreferences();
    void this.takeNewerLayout();
  }

  /** The panel saved its tabs. */
  savedLayout(layoutText: string): void {
    this.#layout.save(layoutText);
  }

  /** Any shared preference changed on the settings page. */
  settingsChanged(changed: (key: string) => boolean): void {
    if (SHARED_PREFERENCE_KEYS.some(changed)) this.savePreferences();
  }

  savePreferences(): void {
    const preferences = parseSharedPreferences(this.#options.settings());
    void this.#options
      .client()
      ?.savePanelState({ preferences })
      .catch(() => undefined);
  }

  /** The app's tabs, when it changed them since Logseq last looked, with Logseq's local tabs kept. */
  async takeNewerLayout(): Promise<void> {
    const { client, prefs, rebuild } = this.#options;
    const state = await client()
      ?.panelState()
      .catch(() => null);
    const layout = state ? this.#layout.newerLayout(state) : null;
    if (!layout) return;

    const current = prefs.get().layout;
    const merged = withLocalTabs(layout.text, current);
    if (merged === current) return;

    prefs.set({ layout: merged });
    rebuild();
  }
}

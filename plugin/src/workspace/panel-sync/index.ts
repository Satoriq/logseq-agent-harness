import type { PanelState, PanelStateWriter, SharedLayout } from '../../../../core/src/contracts/panel-state.ts';
import type { OrchestratorClient } from '../../transport/orchestrator-client/index.ts';
import { LAYOUT_SAVE_DELAY_MS } from './panel-sync-constants.ts';
import { sharedLayoutText } from './shared-layout.ts';

export { sharedLayoutText, withLocalTabs } from './shared-layout.ts';

export type PanelStateClient = Pick<OrchestratorClient, 'panelState' | 'savePanelState'>;

/**
 * Keeps one panel's tabs in step with the other's through the Orchestrator. Each side saves its layout (without
 * browser-local tabs) after a change, and takes only layouts the other side saved since it last looked.
 */
export class LayoutSync {
  readonly #client: () => PanelStateClient | null;
  readonly #side: PanelStateWriter;
  #seenRevision = 0;
  #lastShared: string | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(client: () => PanelStateClient | null, side: PanelStateWriter) {
    this.#client = client;
    this.#side = side;
  }

  /** This panel's layout changed. Saved after a pause, and only when the shared part changed. */
  save(layoutText: string): void {
    const shared = sharedLayoutText(layoutText);
    if (shared === null || shared === this.#lastShared) return;

    this.#lastShared = shared;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.#send(shared), LAYOUT_SAVE_DELAY_MS);
  }

  /** The other side's layout, when it saved one this side has not taken yet. */
  newerLayout(state: PanelState): SharedLayout | null {
    const { layout } = state;
    if (!layout || layout.revision <= this.#seenRevision) return null;

    this.#remember(layout);
    return layout.by === this.#side ? null : layout;
  }

  stop(): void {
    clearTimeout(this.#timer);
  }

  async #send(layout: string): Promise<void> {
    const state = await this.#client()
      ?.savePanelState({ layout })
      .catch(() => null);
    if (state?.layout) this.#remember(state.layout);
  }

  #remember(layout: SharedLayout): void {
    this.#seenRevision = Math.max(this.#seenRevision, layout.revision);
    this.#lastShared = layout.text;
  }
}

import type { SummaryState } from '../../../../core/src/contracts/journal-summaries.ts';
import { toMilliseconds } from '../../../../core/src/shared/units.ts';
import { REFRESH_MS } from '../../chat/journal-summaries-dialog/journal-summaries-dialog-constants.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { updateElement } from '../../shared/dom/element.ts';
import { log } from '../../shared/logger.ts';
import { PANEL_TEXT } from './panel-shell-constants.ts';
import type { PanelDeps } from './types.ts';

/** At most this often when the user moves between pages. While summaries are written, it looks more often. */
const LOOK_AGAIN_MS = toMilliseconds({ minutes: 1 });

/** The top bar's button that stops the journal summaries. It is there only while a model reads the journal. */
export class SummariesBadge {
  readonly root: HTMLButtonElement;
  readonly #orchestrator: PanelDeps['orchestrator'];
  readonly #signal: AbortSignal;
  #lookedAt = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor({ doc, orchestrator }: Pick<PanelDeps, 'doc' | 'orchestrator'>, signal: AbortSignal) {
    this.#orchestrator = orchestrator;
    this.#signal = signal;
    this.root = createButton(doc, {
      ...{ className: '', label: PANEL_TEXT.stopSummaries, title: PANEL_TEXT.stopSummariesTitle, signal },
      onClick: () => void this.#stop(),
    });
    this.root.hidden = true;
    signal.addEventListener('abort', () => clearTimeout(this.#timer), { once: true });
  }

  show({ run }: Pick<SummaryState, 'run'>): void {
    clearTimeout(this.#timer);
    if (this.#signal.aborted) return;

    updateElement(this.root, { hidden: run === null });
    this.root.disabled = false;
    this.root.textContent = run?.total ? PANEL_TEXT.stopSummariesAt(run.done, run.total) : PANEL_TEXT.stopSummaries;
    if (run) this.#timer = setTimeout(() => void this.#look(), REFRESH_MS);
  }

  /** The daily run starts without the window, so it is looked for now and then. */
  async refresh(): Promise<void> {
    if (Date.now() - this.#lookedAt >= LOOK_AGAIN_MS) await this.#look();
  }

  async #look(): Promise<void> {
    this.#lookedAt = Date.now();
    // An older Orchestrator has no summaries, and one that is off writes none.
    const state = await this.#orchestrator?.journalSummaries.state().catch(() => null);
    this.show(state ?? { run: null });
  }

  async #stop(): Promise<void> {
    clearTimeout(this.#timer);
    this.root.disabled = true;

    try {
      const state = await this.#orchestrator?.journalSummaries.stop();
      this.show(state ?? { run: null });
    } catch (error) {
      log.warn('could not stop the journal summaries', error);
      await this.#look();
    }
  }
}

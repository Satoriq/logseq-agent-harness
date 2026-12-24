import { isFlagged } from '../../../../core/src/contracts/pinned-answers.ts';
import type { PinnedAnswer } from '../../../../core/src/contracts/pinned-answers.ts';
import { toMilliseconds } from '../../../../core/src/shared/units.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { PANEL_TEXT } from './panel-shell-constants.ts';
import type { PanelDeps } from './types.ts';

/** A look reads every source of every pinned answer, so moving between pages must not cause many. */
const LOOK_AGAIN_MS = toMilliseconds({ minutes: 5 });

/** The top bar's button for pinned answers whose evidence has changed. Hidden while there are none. */
export class PinnedBadge {
  readonly root: HTMLButtonElement;
  readonly #bridge: PanelDeps['bridge'];
  #lookedAt = 0;

  constructor({ doc, bridge }: Pick<PanelDeps, 'doc' | 'bridge'>, signal: AbortSignal, open: () => void) {
    this.#bridge = bridge;
    this.root = createButton(doc, {
      ...{ className: '', label: PANEL_TEXT.pinnedAnswers(0), title: PANEL_TEXT.pinnedAnswersTitle, signal },
      onClick: open,
    });
    this.root.hidden = true;
  }

  show(pins: readonly PinnedAnswer[]): void {
    this.#lookedAt = Date.now();
    const count = pins.filter(isFlagged).length;
    this.root.hidden = count === 0;
    this.root.textContent = PANEL_TEXT.pinnedAnswers(count);
  }

  async refresh(): Promise<void> {
    if (!this.#bridge || Date.now() - this.#lookedAt < LOOK_AGAIN_MS) return;

    this.#lookedAt = Date.now();
    // An older Bridge has no pinned answers, and one that is off is reported elsewhere.
    const pins = await this.#bridge.pins.list().catch(() => null);
    if (pins) this.show(pins);
  }
}

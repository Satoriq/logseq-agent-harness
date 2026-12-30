import { setAttributes } from './element.ts';
import { STATE_ATTRIBUTE } from './state-classes.ts';

/** What opens: the section under a head line, or single rows inside a section that is already open. */
export type OpeningPart = 'section' | 'rows';

/**
 * Runs a click's change to `root`, so that what it opens grows from nothing (`data-lsai-opening` in folding.css).
 *
 * The mark lasts for one style update. What opens without a click appears at full height, because the transcript
 * measures it at once to follow the newest text.
 */
export function animateOpening(root: HTMLElement, part: OpeningPart, change: () => void): void {
  setAttributes(root, { [STATE_ATTRIBUTE.opening]: part });
  change();
  // Measuring starts the transition while the mark is still there.
  root.getBoundingClientRect();
  root.removeAttribute(STATE_ATTRIBUTE.opening);
}

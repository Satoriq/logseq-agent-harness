import { PANEL_ROOT_ID } from '../../shared/dom/panel-root-constants.ts';

const SCROLLING_OVERFLOW: ReadonlySet<string> = new Set(['auto', 'scroll']);

/** The nearest box around `element` that scrolls by itself, inside the panel only. */
export function scrollParent(element: HTMLElement): HTMLElement | null {
  const view = element.ownerDocument.defaultView;

  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const overflowY = view?.getComputedStyle(parent).overflowY ?? '';
    if (SCROLLING_OVERFLOW.has(overflowY) && parent.scrollHeight > parent.clientHeight) return parent;
    if (parent.id === PANEL_ROOT_ID) return null;
  }

  return null;
}

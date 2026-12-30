import { DOM_ATTRIBUTE, setAttributes } from '../../shared/dom/element.ts';
import { RUN_CLASS } from './chat-view-constants.ts';

export type ActivityDefaults = {
  collapseFloatingActivity?: boolean;
  collapseFullActivity?: boolean;
};

export function setActivityOpen(root: HTMLElement, head: HTMLElement, open: boolean): void {
  root.classList.toggle(RUN_CLASS.open, open);
  setAttributes(head, { [DOM_ATTRIBUTE.ariaExpanded]: String(open) });
}

/** The fold settings changed while the panel stays where it is. */
export function refreshActivityDefault(panel: HTMLElement, settings: ActivityDefaults): void {
  applyActivityDefault(panel, panel.dataset.activityMode === 'floating', settings);
}

/** Keep individual choices until the mode or its default changes. */
export function applyActivityDefault(panel: HTMLElement, floating: boolean, settings: ActivityDefaults): void {
  const collapsed = floating ? settings.collapseFloatingActivity !== false : settings.collapseFullActivity === true;
  const mode = floating ? 'floating' : 'full';
  const { dataset } = panel;
  if (dataset.activityMode === mode && dataset.activityCollapsed === String(collapsed)) return;

  dataset.activityMode = mode;
  dataset.activityCollapsed = String(collapsed);

  for (const head of panel.querySelectorAll<HTMLElement>(`.${RUN_CLASS.head}`)) {
    const root = head.closest<HTMLElement>(`.${RUN_CLASS.card}`);
    if (root) setActivityOpen(root, head, !collapsed);
  }
}

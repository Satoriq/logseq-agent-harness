import { createWindowButton, floatingButtons } from '../floating-panel/buttons.ts';
import type { WindowAction } from '../floating-panel/buttons.ts';
import type { FloatingPanel } from '../floating-panel/index.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement } from '../../shared/dom/element.ts';
import { icon } from '../../shared/icon-library/index.ts';
import { PANEL_CLASS, PANEL_ICON_SIZE_PX, PANEL_TEXT } from './panel-shell-constants.ts';

/** The button that moves the chat into its own window or back into Logseq. */
export type PanelWindowMove = { action: WindowAction; onClick: () => void };

/** Builds a host's own head controls; they live as long as `signal`. */
export type PanelHeadControls = (head: HTMLElement, signal: AbortSignal) => HTMLElement[];

export type PanelHeadOptions = {
  /** Null in the pop-out window, where floating inside Logseq's page has no meaning. */
  floating: FloatingPanel | null;
  /** Absent where the host can't move the chat, such as the test harness. */
  windowMove?: PanelWindowMove;
  /** Shows the chat in the Logseq AI app; only when the app is installed. It then takes the pop-out's place. */
  appMove?: PanelWindowMove;
  headControls?: PanelHeadControls;
  signal: AbortSignal;
  /** The suitcase, which counts for itself. */
  jobs: HTMLElement;
  continuous: HTMLElement;
  /** What's wrong, between the buttons. */
  alert: HTMLElement;
  onToggleSidebar: () => void;
  onNewChat: () => void;
  onClose: () => void;
};

/** The panel's top bar. */
export function createPanelHead(doc: Document, options: PanelHeadOptions): HTMLElement {
  const toggle = createButton(doc, {
    className: PANEL_CLASS.sidebarToggle,
    title: PANEL_TEXT.toggleSidebar,
    icon: icon(doc, 'sidebar', PANEL_ICON_SIZE_PX),
    onClick: options.onToggleSidebar,
  });
  const newChat = createButton(doc, {
    className: PANEL_CLASS.newChatButton,
    title: PANEL_TEXT.newChat,
    icon: icon(doc, 'plus', PANEL_ICON_SIZE_PX),
    onClick: options.onNewChat,
  });
  const close = createButton(doc, {
    className: PANEL_CLASS.closeButton,
    title: PANEL_TEXT.close,
    icon: icon(doc, 'close', PANEL_ICON_SIZE_PX),
    onClick: options.onClose,
  });
  const head = createElement(doc, 'div', {
    className: PANEL_CLASS.head,
    children: [toggle, newChat, options.jobs, options.continuous, options.alert],
  });
  head.append(...createPlacementButtons(head, options), close);
  return head;
}

/**
 * Float or dock inside Logseq, then the move to or from the pop-out window. With the app installed its button
 * replaces "pop out": both put the chat above other apps, and the app is the one that stays.
 */
function createPlacementButtons(head: HTMLElement, options: PanelHeadOptions): HTMLElement[] {
  const { floating, windowMove, appMove, headControls, signal } = options;
  const floatControls = floating ? floatingButtons(head, floating, signal) : [];
  const hostControls = headControls?.(head, signal) ?? [];
  const shownWindowMove = appMove && windowMove?.action === 'popOut' ? undefined : windowMove;
  const moves = [shownWindowMove, appMove].filter((move) => move !== undefined);
  return [
    ...floatControls,
    ...hostControls,
    ...moves.map((move) => createWindowButton(head.ownerDocument, { ...move, signal })),
  ];
}

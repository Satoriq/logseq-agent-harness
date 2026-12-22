import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, setAttributes, isNode } from '../../shared/dom/element.ts';
import { icon } from '../../shared/icon-library/index.ts';
import { PANEL_CLASS, PANEL_ICON_SIZE_PX } from '../panel-shell/panel-shell-constants.ts';
import { FLOAT_CLASS, FLOAT_MENU_TEXT, FLOAT_TEXT, MIN_OPACITY } from './floating-panel-constants.ts';
import type { FloatingPanel } from './index.ts';

/** Out into its own window, or back into Logseq's page. */
export type WindowAction = 'popOut' | 'popIn' | 'toApp';

export type WindowButtonOptions = { action: WindowAction; signal: AbortSignal; onClick: () => void };

/** What the window menu changes: the floating panel inside Logseq, or the Logseq AI app's window. */
export type WindowSettingsPort = {
  readonly state: { readonly pinned: boolean; readonly opacity?: number };
  configure: (settings: Partial<{ pinned: boolean; opacity: number }>) => void;
};

/** The menu button's title, the note under "Always on top", and the notes at the end. */
export type WindowMenuText = { menu: string; pinNote: string; notes: readonly string[] };

function opacityField(doc: Document, port: WindowSettingsPort): HTMLElement {
  const slider = createElement(doc, 'input', {
    attributes: {
      type: 'range',
      min: MIN_OPACITY,
      max: 100,
      step: 5,
      value: port.state.opacity,
      'aria-label': FLOAT_TEXT.opacity,
    },
  });
  const value = createElement(doc, 'span', { text: `${slider.value}%` });

  slider.oninput = () => {
    value.textContent = `${slider.value}%`;
  };

  slider.onchange = () => port.configure({ opacity: slider.valueAsNumber });
  return createElement(doc, 'label', { text: FLOAT_TEXT.opacity, children: [value, slider] });
}

function settings(doc: Document, port: WindowSettingsPort, text: WindowMenuText) {
  const pin = createElement(doc, 'input', { attributes: { type: 'checkbox' } });
  pin.checked = port.state.pinned;
  pin.onchange = () => port.configure({ pinned: pin.checked });
  return createElement(doc, 'div', {
    className: FLOAT_CLASS.settings,
    hidden: true,
    children: [
      createElement(doc, 'label', { text: FLOAT_TEXT.pin, children: [pin] }),
      createElement(doc, 'small', { text: text.pinNote }),
      port.state.opacity !== undefined && opacityField(doc, port),
      ...text.notes.map((note) => createElement(doc, 'small', { text: note })),
    ],
  });
}

/** The window settings gear opens a menu that closes on an outside click or Escape. */
export function windowSettingsMenu(
  head: HTMLElement,
  port: WindowSettingsPort,
  options: { text: WindowMenuText; signal: AbortSignal },
): HTMLElement[] {
  const { text, signal } = options;
  const doc = head.ownerDocument;
  const box = settings(doc, port, text);

  const show = (open: boolean) => {
    box.hidden = !open;
    setAttributes(menu, { 'aria-expanded': String(open) });
  };

  const menu = createButton(doc, {
    className: FLOAT_CLASS.menuButton,
    title: text.menu,
    icon: icon(doc, 'settings', PANEL_ICON_SIZE_PX),
    onClick: () => show(box.hidden),
    signal,
  });
  show(false);

  const dismiss = (event: Event) => {
    if (!box.hidden && isNode(event.target) && !box.contains(event.target) && !menu.contains(event.target)) show(false);
  };

  doc.addEventListener('pointerdown', dismiss, { capture: true, signal });
  doc.addEventListener('focusin', dismiss, { signal });
  head.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape' && !box.hidden) {
        event.preventDefault();
        show(false);
        menu.focus();
      }
    },
    { signal },
  );
  return [menu, box];
}

export function floatingButtons(head: HTMLElement, panel: FloatingPanel, signal: AbortSignal) {
  head.addEventListener(
    'pointerdown',
    (event) => {
      if (event.target === head || (event.target as Element).className === PANEL_CLASS.alert) {
        panel.startDrag(event, 'move');
      }
    },
    { signal },
  );

  return [
    ...windowSettingsMenu(head, panel, { text: FLOAT_MENU_TEXT, signal }),
    modeButton(head.ownerDocument, panel, signal),
  ];
}

function modeButton(doc: Document, panel: FloatingPanel, signal: AbortSignal) {
  const refresh = () => {
    const action = panel.state.enabled ? 'dock' : 'float';
    toggle.title = FLOAT_TEXT[action];
    setAttributes(toggle, { 'aria-label': toggle.title });
    toggle.replaceChildren(icon(doc, panel.state.enabled ? 'float' : 'dock', PANEL_ICON_SIZE_PX));
  };

  const toggle = createButton(doc, {
    className: PANEL_CLASS.iconButton,
    title: FLOAT_TEXT.float,
    signal,
    onClick: () => {
      panel.toggle();
      refresh();
      toggle.focus({ preventScroll: true });
    },
  });
  refresh();
  return toggle;
}

/** Moves the chat between Logseq's page and its own window. */
export function createWindowButton(doc: Document, options: WindowButtonOptions): HTMLButtonElement {
  return createButton(doc, {
    className: PANEL_CLASS.iconButton,
    title: FLOAT_TEXT[options.action],
    icon: icon(doc, options.action, PANEL_ICON_SIZE_PX),
    signal: options.signal,
    onClick: options.onClick,
  });
}

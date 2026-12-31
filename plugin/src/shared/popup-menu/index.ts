import { Component } from '../dom/component.ts';
import { anchoredOverlayMaximumHeight, anchoredOverlayPosition } from '../dom/anchored-overlay.ts';
import { updateElement, createElement, DOM_ATTRIBUTE, isNode, setAttributes } from '../dom/element.ts';
import { PANEL_ROOT_SELECTOR } from '../dom/panel-root-constants.ts';
import { rovingTargetIndex } from '../dom/keyboard.ts';
import { icon } from '../icon-library/index.ts';

import {
  POPUP_MENU_ATTRIBUTE,
  POPUP_MENU_CLASS,
  POPUP_MENU_KEY,
  POPUP_MENU_LAYOUT,
  POPUP_MENU_ROLE,
  POPUP_MENU_SELECTOR,
  POPUP_MENU_TEXT,
} from './popup-menu-constants.ts';
import { withHelp } from './menu-help.ts';
import type { MenuHandle, MenuRow, Picker } from './types';

const MIN_HEIGHT = 240;
const ACTION_ICON_SIZE = 14;

const KEYBOARD_FOCUS = ':focus-visible';
const INITIAL_READ_BUDGET_MS = 200;
const MODEL_REFRESH_MS = 30_000;

export { EFFORT_LABEL, effortRows } from './effort-rows.ts';
export type { MenuHandle, MenuRow, ModelChoice, Picker } from './types';

/**
 * The panel's lists. A <select> opens the system's own menu, which can't look like the panel. A
 * menu sits on the panel itself rather than next to its button, because a split pane would
 * cover it. Built with createElement/textContent only (see markdown-renderer.ts for the rules).
 */

const CHEVRON_SIZE_PX = 14;

export { menuModels, modelRows, type ModelRowOptions } from './model-rows.ts';
/** Only one is open at a time. */
let closeOpen: (() => void) | null = null;

export function closeMenu(): void {
  closeOpen?.();
}

type PopupMenuOptions = {
  anchor: HTMLElement;
  host: HTMLElement;
  rows: readonly MenuRow[];
  onClosed: () => void;
};

function createPopupMenuRoot(document: Document): HTMLDivElement {
  return createElement(document, 'div', {
    className: POPUP_MENU_CLASS.root,
    tabIndex: -1,
    attributes: { [DOM_ATTRIBUTE.role]: POPUP_MENU_ROLE.menu },
  });
}

/** A short-lived anchored menu. Its DOM listeners are released as soon as it closes. */
class PopupMenu extends Component {
  #opening: Promise<void>[] = [];
  #refreshTimer?: ReturnType<typeof setTimeout>;
  readonly #anchor: HTMLElement;
  readonly #host: HTMLElement;
  readonly #document: Document;
  readonly #onClosed: () => void;

  constructor(options: PopupMenuOptions) {
    super(createPopupMenuRoot(options.anchor.ownerDocument));
    this.#anchor = options.anchor;
    this.#host = options.host;
    this.#document = options.anchor.ownerDocument;
    this.#onClosed = options.onClosed;
    this.root.append(...options.rows.map((row) => this.#createRow(row)));
    this.root.addEventListener('keydown', (event) => this.#handleKeydown(event), { signal: this.signal });
    // The pointer marks its own row. A second marked one would look chosen.
    this.root.addEventListener('pointermove', () => this.#showKeyboard(false), { signal: this.signal });
  }

  mount(): void {
    this.#showKeyboard(this.#anchor.matches(KEYBOARD_FOCUS));
    this.#host.appendChild(this.root);
    this.#anchor.classList.add(POPUP_MENU_CLASS.anchorOpen);
    this.#listenOutsideOnNextTurn();

    if (!this.#opening.length) {
      this.#position();
      this.#focusFirstItem();
      return;
    }

    // Keep Escape and Tab working while sections finish their initial measurements.
    setAttributes(this.root, { [DOM_ATTRIBUTE.ariaBusy]: 'true' });
    this.root.focus({ preventScroll: true });
    // A slow provider must not indefinitely block cached choices or loading hints.
    const fallback = setTimeout(() => this.#reveal(true), INITIAL_READ_BUDGET_MS);
    void Promise.allSettled(this.#opening).then(() => {
      clearTimeout(fallback);
      this.#reveal(false);
    });
  }

  #reveal(stillLoading: boolean): void {
    if (this.signal.aborted || !this.#opening.length) return;

    this.#opening = [];
    setAttributes(this.root, { [DOM_ATTRIBUTE.ariaBusy]: null });

    if (stillLoading) {
      // Reserve room for late rows. Overflow scrolls inside the same anchored box.
      this.root.style.height = `${Math.max(MIN_HEIGHT, this.root.offsetHeight)}px`;
    }

    this.#layout();
  }

  /** Render cached rows immediately. Keep the focused model when new choices arrive. */
  async refreshWhileOpen(refresh: () => Promise<boolean>, rows: () => MenuRow[]): Promise<void> {
    const changed = await refresh();
    if (this.signal.aborted || !this.#anchor.isConnected) return;

    if (changed) {
      const focused = this.#enabledItems().find((item) => item === this.#document.activeElement)?.dataset.value;
      const scroll = this.root.scrollTop;
      this.root.replaceChildren(...rows().map((row) => this.#createRow(row)));
      this.#position();
      this.root.scrollTop = scroll;

      if (focused) {
        const items = this.#enabledItems();
        (items.find((item) => item.dataset.value === focused) ?? items[0])?.focus({ preventScroll: true });
      }
    }

    this.#refreshTimer = setTimeout(() => void this.refreshWhileOpen(refresh, rows), MODEL_REFRESH_MS);
  }

  override destroy(): void {
    clearTimeout(this.#refreshTimer);
    super.destroy();
    this.root.remove();
    this.#anchor.classList.remove(POPUP_MENU_CLASS.anchorOpen);
  }

  close(): void {
    this.destroy();
    this.#onClosed();
  }

  #createRow(row: MenuRow): HTMLElement {
    if (row.kind === 'group') {
      return createElement(this.#document, 'div', {
        className: POPUP_MENU_CLASS.group,
        text: row.label,
      });
    }

    return row.kind === 'section' ? row.create(this.#handle()) : this.#createItem(row);
  }

  #handle(): MenuHandle {
    return {
      signal: this.signal,
      close: () => this.#closeToAnchor(),
      layout: () => this.#layout(),
      waitFor: (ready) => {
        if (!this.root.isConnected) this.#opening.push(ready);
      },
    };
  }

  /**
   * A section can change while the menu is still being built, and can remove the row that had the focus.
   * The menu itself has it only while there was no row yet.
   */
  #layout(): void {
    if (!this.root.isConnected || this.#opening.length) return;

    this.#position();
    const { activeElement } = this.#document;
    if (activeElement === this.root || !this.root.contains(activeElement)) this.#focusFirstItem();
  }

  /** Back on the menu's button first, as after Escape: a dialog the pick opens returns focus there. */
  #closeToAnchor(): void {
    this.close();
    this.#anchor.focus({ preventScroll: true });
  }

  #createLabel({ label, detail }: Extract<MenuRow, { kind: 'item' }>): HTMLSpanElement {
    if (detail === undefined) {
      return createElement(this.#document, 'span', { className: POPUP_MENU_CLASS.label, text: label });
    }

    return createElement(this.#document, 'span', {
      className: POPUP_MENU_CLASS.rowWords,
      children: [
        createElement(this.#document, 'span', { className: POPUP_MENU_CLASS.rowName, text: label }),
        createElement(this.#document, 'span', { className: POPUP_MENU_CLASS.rowDetail, text: detail }),
      ],
    });
  }

  #checkMark(row: Extract<MenuRow, { kind: 'item' }>) {
    const checkMark =
      !row.toggle && row.on
        ? createElement(this.#document, 'span', { className: POPUP_MENU_CLASS.check, text: POPUP_MENU_TEXT.check })
        : null;
    return checkMark;
  }
  #createItem(row: Extract<MenuRow, { kind: 'item' }>): HTMLElement {
    const label = this.#createLabel(row);
    const switchIndicator = row.toggle
      ? createElement(this.#document, 'span', { className: POPUP_MENU_CLASS.switch })
      : null;
    const checkMark = this.#checkMark(row);
    const button = createElement(this.#document, 'button', {
      className: POPUP_MENU_CLASS.item,
      title: row.title === '' ? undefined : row.title,
      dataset: row.value === undefined ? undefined : { value: row.value },
      attributes: {
        [DOM_ATTRIBUTE.type]: 'button',
        [DOM_ATTRIBUTE.role]: row.toggle ? POPUP_MENU_ROLE.checkbox : POPUP_MENU_ROLE.item,
        [POPUP_MENU_ATTRIBUTE.item]: true,
      },
      children: [row.name ? icon(this.#document, row.name) : null, label, switchIndicator, checkMark],
    });
    button.disabled = row.disabled === true;
    if (switchIndicator) this.#bindToggle(button, switchIndicator, row);
    else this.#bindPick(button, row);

    if (row.edit) {
      const pencil = createElement(this.#document, 'button', {
        className: POPUP_MENU_CLASS.edit,
        title: row.edit.title,
        attributes: {
          type: 'button',
          role: POPUP_MENU_ROLE.item,
          'aria-label': row.edit.title,
          [POPUP_MENU_ATTRIBUTE.item]: true,
        },
        children: [icon(this.#document, 'pencil', ACTION_ICON_SIZE)],
      });
      this.#bindPick(pencil, { kind: 'item', label: row.edit.title, pick: row.edit.pick });
      return createElement(this.#document, 'div', { className: POPUP_MENU_CLASS.helpRow, children: [button, pencil] });
    }

    return row.help ? withHelp(button, row.help) : button;
  }

  #bindToggle(button: HTMLButtonElement, indicator: HTMLSpanElement, row: Extract<MenuRow, { kind: 'item' }>): void {
    let isOn = row.on === true;

    const show = (): void => {
      indicator.classList.toggle(POPUP_MENU_CLASS.switchOn, isOn);
      setAttributes(button, { [DOM_ATTRIBUTE.ariaChecked]: String(isOn) });
    };

    show();
    button.addEventListener(
      'click',
      () => {
        isOn = !isOn;
        show();
        row.pick();
      },
      { signal: this.signal },
    );
  }

  #bindPick(button: HTMLButtonElement, row: Extract<MenuRow, { kind: 'item' }>): void {
    button.addEventListener(
      'click',
      () => {
        this.#closeToAnchor();
        row.pick();
      },
      { signal: this.signal },
    );
  }

  #handleKeydown(event: KeyboardEvent): void {
    if (this.#opening.length && event.key !== POPUP_MENU_KEY.close && event.key !== POPUP_MENU_KEY.leave) return;

    if (event.key === POPUP_MENU_KEY.forward || event.key === POPUP_MENU_KEY.backward) {
      const items = this.#enabledItems();
      const activeIndex = items.findIndex((item) => item === this.#document.activeElement);
      const targetIndex = rovingTargetIndex(event.key, {
        currentIndex: activeIndex,
        count: items.length,
        axis: 'vertical',
      });
      event.preventDefault();
      this.#showKeyboard(true);
      if (targetIndex !== null) items[targetIndex]?.focus();

      return;
    }

    if (event.key === POPUP_MENU_KEY.close) {
      // Only the menu: a settings window under it stays open.
      event.preventDefault();
      event.stopPropagation();
      this.close();
      this.#anchor.focus({ preventScroll: true });
    } else if (event.key === POPUP_MENU_KEY.leave) {
      this.close();
    }
  }

  #enabledItems(): HTMLElement[] {
    return [...this.root.querySelectorAll<HTMLElement>(POPUP_MENU_SELECTOR.enabledItem)];
  }

  #listenOutsideOnNextTurn(): void {
    // The press that opened the menu must not count as outside it.
    setTimeout(() => {
      if (!this.signal.aborted) {
        this.#document.addEventListener('pointerdown', (event) => this.#handleOutsidePointer(event), {
          capture: true,
          signal: this.signal,
        });
      }
    }, POPUP_MENU_LAYOUT.outsideListenerDelayMs);
  }

  #handleOutsidePointer(event: PointerEvent): void {
    const target = event.target;
    if (!isNode(target)) return;
    if (!this.root.contains(target) && !this.#anchor.contains(target)) this.close();
  }

  #position(): void {
    const hostBounds = this.#host.getBoundingClientRect();
    const anchorBounds = this.#anchor.getBoundingClientRect();
    this.root.style.maxHeight = `${anchoredOverlayMaximumHeight({ hostBounds, anchorBounds })}px`;
    const { top, left } = anchoredOverlayPosition({
      hostBounds,
      anchorBounds,
      overlaySize: { width: this.root.offsetWidth, height: this.root.offsetHeight },
    });
    this.root.style.top = `${top}px`;
    this.root.style.left = `${left}px`;
  }

  #showKeyboard(isShown: boolean): void {
    this.root.classList.toggle(POPUP_MENU_CLASS.keyboard, isShown);
  }

  /** The menu itself has the focus when there is no first item, so Escape still closes it. */
  #focusFirstItem(): void {
    (this.#enabledItems()[0] ?? this.root).focus({ preventScroll: true });
  }
}

export function openMenu(anchor: HTMLElement, rows: MenuRow[], live?: Pick<PickerOptions, 'refresh' | 'rows'>): void {
  const wasOpen = anchor.classList.contains(POPUP_MENU_CLASS.anchorOpen);
  closeOpen?.();
  // A second click on the button closes it.
  if (wasOpen) return;

  const host = anchor.closest<HTMLElement>(PANEL_ROOT_SELECTOR);
  if (!host) return;

  const menu = new PopupMenu({ anchor, host, rows, onClosed: () => (closeOpen = null) });
  const close = (): void => menu.close();
  menu.mount();
  closeOpen = close;
  if (live?.refresh) void menu.refreshWhileOpen(live.refresh, live.rows);
}

export type PickerOptions = {
  className: string;
  title: string;
  rows: () => MenuRow[];
  refresh?: () => Promise<boolean>;
};

/** A button that shows what's picked and opens a list of the rest. */
export function picker(doc: Document, { className, title, rows, refresh }: PickerOptions): Picker {
  const text = createElement(doc, 'span');
  const root = createElement(doc, 'button', {
    className,
    title,
    attributes: {
      [DOM_ATTRIBUTE.type]: 'button',
      [DOM_ATTRIBUTE.ariaHasPopup]: POPUP_MENU_ROLE.menu,
    },
    children: [text, icon(doc, 'chevron', CHEVRON_SIZE_PX)],
  });
  root.addEventListener('click', (event) => {
    event.preventDefault();
    openMenu(root, rows(), { refresh, rows });
  });
  return {
    root,
    set: (label, value, short) => {
      if (short) {
        text.replaceChildren(
          createElement(doc, 'span', { className: POPUP_MENU_CLASS.fullLabel, text: label }),
          createElement(doc, 'span', { className: POPUP_MENU_CLASS.shortLabel, text: short }),
        );
      } else updateElement(text, { text: label });

      setAttributes(root, { [DOM_ATTRIBUTE.ariaLabel]: short ? label : undefined });
      root.title = short ? `${title} · ${label}` : title;
      root.dataset.value = value;
    },
  };
}

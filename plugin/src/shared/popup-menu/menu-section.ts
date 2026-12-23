import { createButton } from '../dom/buttons.ts';
import { createElement, DOM_ATTRIBUTE, setAttributes } from '../dom/element.ts';
import { icon } from '../icon-library/index.ts';
import type { IconName } from '../icon-library/index.ts';
import {
  POPUP_MENU_ATTRIBUTE,
  POPUP_MENU_CLASS,
  POPUP_MENU_ROLE,
  POPUP_MENU_SELECTOR,
  POPUP_MENU_TEXT,
} from './popup-menu-constants.ts';
import type { MenuHandle } from './types.ts';

/** What a section of a menu is made of: a text box, a list under it, lines that explain, and rows that act. */
export type SectionPlace = { doc: Document; menu: MenuHandle };

export type MenuActionRow = {
  label: string;
  title: string;
  name?: IconName;
  /** This one is chosen now. */
  isOn?: boolean;
  onClick: () => void;
};

/** A text box that takes part in the menu's arrow keys. Enter does what `onEnter` says. */
export function menuTextBox(
  { doc, menu }: SectionPlace,
  { label, onInput, onEnter }: { label: string; onInput?: () => void; onEnter: () => void },
): HTMLInputElement {
  const box = createElement(doc, 'input', {
    className: POPUP_MENU_CLASS.textBox,
    attributes: {
      [DOM_ATTRIBUTE.type]: 'text',
      [DOM_ATTRIBUTE.placeholder]: label,
      [DOM_ATTRIBUTE.ariaLabel]: label,
      [DOM_ATTRIBUTE.autocomplete]: 'off',
      [DOM_ATTRIBUTE.spellcheck]: 'false',
      [POPUP_MENU_ATTRIBUTE.item]: true,
    },
  });
  if (onInput) box.addEventListener('input', onInput, { signal: menu.signal });

  box.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;

      event.preventDefault();
      onEnter();
    },
    { signal: menu.signal },
  );
  return box;
}

export function menuList(doc: Document, label: string): HTMLElement {
  return createElement(doc, 'div', {
    className: POPUP_MENU_CLASS.list,
    attributes: { [DOM_ATTRIBUTE.role]: 'group', [DOM_ATTRIBUTE.ariaLabel]: label },
  });
}

/** Fewer matches must not make the menu smaller while you type. */
export function keepListHeight(list: HTMLElement): void {
  const { style } = list;
  if (style.minHeight === '') style.minHeight = `${list.offsetHeight}px`;
}

export function clickFirstRow(list: HTMLElement): void {
  list.querySelector<HTMLElement>(POPUP_MENU_SELECTOR.enabledItem)?.click();
}

export function menuHint(doc: Document, text: string): HTMLElement {
  return createElement(doc, 'p', { className: POPUP_MENU_CLASS.hint, text });
}

/** Looks like the menu's own rows. The menu stays open, so `onClick` closes it when that is wanted. */
export function menuActionRow({ doc, menu }: SectionPlace, action: MenuActionRow): HTMLButtonElement {
  const { label, title, name, isOn, onClick } = action;
  const row = createButton(doc, {
    className: POPUP_MENU_CLASS.item,
    title,
    content: [
      name && icon(doc, name),
      createElement(doc, 'span', { className: POPUP_MENU_CLASS.label, text: label }),
      isOn && createElement(doc, 'span', { className: POPUP_MENU_CLASS.check, text: POPUP_MENU_TEXT.check }),
    ],
    signal: menu.signal,
    onClick,
  });
  setAttributes(row, { [DOM_ATTRIBUTE.role]: POPUP_MENU_ROLE.item, [POPUP_MENU_ATTRIBUTE.item]: true });
  return row;
}

export type MenuCheckRow = {
  name: string;
  /** A line under the name. Empty shows none. */
  detail: string;
  title: string;
  isChecked: boolean;
  isDisabled?: boolean;
  onClick: () => void;
};

/** A row of a checklist. The menu stays open, and the row is changed in place so it keeps the focus. */
export function menuCheckRow({ doc, menu }: SectionPlace, row: MenuCheckRow): HTMLButtonElement {
  const { name, detail, onClick } = row;
  const words = createElement(doc, 'span', {
    className: POPUP_MENU_CLASS.rowWords,
    children: [
      createElement(doc, 'span', { className: POPUP_MENU_CLASS.rowName, text: name }),
      detail !== '' && createElement(doc, 'span', { className: POPUP_MENU_CLASS.rowDetail, text: detail }),
    ],
  });
  const button = createButton(doc, {
    className: POPUP_MENU_CLASS.item,
    title: row.title,
    content: [words],
    signal: menu.signal,
    onClick,
  });
  setAttributes(button, { [DOM_ATTRIBUTE.role]: POPUP_MENU_ROLE.checkbox, [POPUP_MENU_ATTRIBUTE.item]: true });
  updateCheckRow(button, row);
  return button;
}

export function updateCheckRow(
  row: HTMLButtonElement,
  { title, isChecked, isDisabled = false }: Pick<MenuCheckRow, 'title' | 'isChecked' | 'isDisabled'>,
): void {
  const target = row;
  target.disabled = isDisabled;
  target.title = title;
  setAttributes(row, { [DOM_ATTRIBUTE.ariaChecked]: String(isChecked) });
}

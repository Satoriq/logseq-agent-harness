import { createElement, DOM_ATTRIBUTE } from '../dom/element.ts';
import { POPUP_MENU_ATTRIBUTE, POPUP_MENU_CLASS, POPUP_MENU_ROLE, POPUP_MENU_TEXT } from './popup-menu-constants.ts';
import type { MenuHelp } from './types';

/**
 * Puts a "?" beside a row. It is a link next to the row's button, not in it, so a click on it doesn't pick the row.
 * Logseq opens such a link in the browser.
 */
export function withHelp(row: HTMLButtonElement, { url, title }: MenuHelp): HTMLElement {
  const doc = row.ownerDocument;
  const link = createElement(doc, 'a', {
    className: POPUP_MENU_CLASS.help,
    text: POPUP_MENU_TEXT.help,
    title,
    attributes: {
      href: url,
      target: '_blank',
      rel: 'noopener noreferrer',
      [DOM_ATTRIBUTE.role]: POPUP_MENU_ROLE.item,
      [DOM_ATTRIBUTE.ariaLabel]: title,
      [POPUP_MENU_ATTRIBUTE.item]: true,
    },
  });
  return createElement(doc, 'div', { className: POPUP_MENU_CLASS.helpRow, children: [row, link] });
}

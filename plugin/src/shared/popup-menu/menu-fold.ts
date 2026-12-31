import type { IconName } from '../icon-library/types.ts';
import { createButton } from '../dom/buttons.ts';
import { createElement, DOM_ATTRIBUTE, setAttributes, setChildren, updateElement } from '../dom/element.ts';
import { icon } from '../icon-library/index.ts';
import type { SectionPlace } from './menu-section.ts';
import {
  POPUP_MENU_ATTRIBUTE,
  POPUP_MENU_CLASS,
  POPUP_MENU_ROLE,
  POPUP_MENU_SELECTOR,
} from './popup-menu-constants.ts';

const ARROW_SIZE_PX = 14;

export type MenuFoldOptions = SectionPlace & {
  name?: IconName;
  label: string;
  title: string;
  /** What is chosen in it, beside the label. */
  note: () => string;
  isOpen: boolean;
  onToggle: (isOpen: boolean) => void;
  /** Made each time it opens, so a closed part reads nothing. */
  create: (refresh: () => void) => HTMLElement;
};

/** A part of a menu that is one row until it is opened. */
export function menuFold(options: MenuFoldOptions): HTMLElement {
  const { doc, menu, label, title, note, onToggle, create } = options;
  const noteText = createElement(doc, 'span', { className: POPUP_MENU_CLASS.foldNote });
  const content = createElement(doc, 'div');
  let { isOpen } = options;

  const refresh = (): void => updateElement(noteText, { text: note() });

  const show = (): void => {
    setAttributes(head, { [DOM_ATTRIBUTE.ariaExpanded]: String(isOpen) });
    setChildren(content, isOpen ? [create(refresh)] : []);
    refresh();
  };

  const head = createButton(doc, {
    className: POPUP_MENU_CLASS.foldHead,
    title,
    content: [
      options.name && icon(doc, options.name),
      createElement(doc, 'span', { className: POPUP_MENU_CLASS.label, text: label }),
      noteText,
      createElement(doc, 'span', {
        className: POPUP_MENU_CLASS.foldArrow,
        children: [icon(doc, 'chevron', ARROW_SIZE_PX)],
      }),
    ],
    signal: menu.signal,
    onClick: () => {
      isOpen = !isOpen;
      onToggle(isOpen);
      show();
      menu.layout();
      content.querySelector<HTMLElement>(POPUP_MENU_SELECTOR.enabledItem)?.focus({ preventScroll: true });
    },
  });
  setAttributes(head, { [DOM_ATTRIBUTE.role]: POPUP_MENU_ROLE.item, [POPUP_MENU_ATTRIBUTE.item]: true });
  show();
  return createElement(doc, 'div', { className: POPUP_MENU_CLASS.fold, children: [head, content] });
}

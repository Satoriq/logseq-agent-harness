import type { ContinueStatus } from '../../../../core/src/contracts/chat-records.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, DOM_ATTRIBUTE, setAttributes, updateElement } from '../../shared/dom/element.ts';
import { menuHint, type SectionPlace } from '../../shared/popup-menu/menu-section.ts';
import {
  POPUP_MENU_ATTRIBUTE,
  POPUP_MENU_CLASS,
  POPUP_MENU_ROLE,
} from '../../shared/popup-menu/popup-menu-constants.ts';
import { CONTINUOUS_GROUPS, CONTINUOUS_TEXT } from './continuous-constants.ts';
import type { SampleChat } from './demo-activity-constants.ts';

type ChatRow = { chat: ContinueStatus; title: string; summary: HTMLElement; onClick: () => void };

function isSample(chat: ContinueStatus): chat is SampleChat {
  return 'prompt' in chat;
}

function createRow({ doc, menu }: SectionPlace, { chat, title, summary, onClick }: ChatRow): HTMLButtonElement {
  const row = createButton(doc, {
    className: POPUP_MENU_CLASS.item,
    title,
    content: [createElement(doc, 'strong', { text: chat.title }), summary],
    signal: menu.signal,
    onClick,
  });
  setAttributes(row, { [DOM_ATTRIBUTE.role]: POPUP_MENU_ROLE.item, [POPUP_MENU_ATTRIBUTE.item]: true });
  return row;
}

/** A sample has no chat behind it, so its conversation opens inside the row. */
function sampleRow(place: SectionPlace, chat: SampleChat): HTMLButtonElement {
  const summary = createElement(place.doc, 'span', { text: chat.summary });
  let isExpanded = false;

  const row = createRow(place, {
    chat,
    summary,
    title: CONTINUOUS_TEXT.sampleTitle,
    onClick: () => {
      isExpanded = !isExpanded;
      setAttributes(row, { [DOM_ATTRIBUTE.ariaExpanded]: String(isExpanded) });
      updateElement(summary, { text: isExpanded ? CONTINUOUS_TEXT.sample(chat.prompt, chat.summary) : chat.summary });
      place.menu.layout();
    },
  });
  setAttributes(row, { [DOM_ATTRIBUTE.ariaExpanded]: String(isExpanded) });
  return row;
}

function liveRow(place: SectionPlace, chat: ContinueStatus, openChat: (id: string) => void): HTMLButtonElement {
  return createRow(place, {
    chat,
    summary: createElement(place.doc, 'span', { text: chat.summary }),
    title: chat.title,
    onClick: () => {
      place.menu.close();
      openChat(chat.id);
    },
  });
}

/** The Continue chats, grouped by what they need from the user. */
export function continuousSections(
  place: SectionPlace,
  chats: readonly ContinueStatus[],
  openChat: (id: string) => void,
): HTMLElement[] {
  const { doc } = place;
  if (!chats.length) return [menuHint(doc, CONTINUOUS_TEXT.empty)];

  return CONTINUOUS_GROUPS.flatMap(({ state, name }) => {
    const matches = chats.filter((chat) => chat.state === state);
    if (!matches.length) return [];

    const heading = createElement(doc, 'strong', { text: CONTINUOUS_TEXT.heading(name, matches.length) });
    const rows = matches.map((chat) => (isSample(chat) ? sampleRow(place, chat) : liveRow(place, chat, openChat)));
    return [createElement(doc, 'div', { dataset: { state }, children: [heading, ...rows] })];
  });
}

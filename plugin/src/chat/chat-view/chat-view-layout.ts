import { createElement } from '../../shared/dom/element.ts';
import type { ChatFeed } from './chat-feed.ts';
import { CHAT_VIEW_CLASS } from './chat-view-constants.ts';

/** Places a chat's parts: the transcript above, and everything around the message box below it. */
export function chatViewLayout(
  doc: Document,
  { transcript, reviewTray, queue }: ChatFeed,
  footer: { above: HTMLElement[]; composer: HTMLElement },
): { workspace: HTMLElement; foot: HTMLElement } {
  const workspace = createElement(doc, 'div', {
    className: CHAT_VIEW_CLASS.workspace,
    children: [transcript.log, reviewTray.root, transcript.jump],
  });
  const foot = createElement(doc, 'div', {
    className: CHAT_VIEW_CLASS.footer,
    children: [...footer.above, queue.root, reviewTray.dock, footer.composer],
  });
  return { workspace, foot };
}

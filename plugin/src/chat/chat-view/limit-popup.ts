import { WARNING_POLICY } from '../../../../core/src/contracts/warning-codes.ts';
import { recordWarning, type WarningContext } from '../../shared/warning-log/index.ts';
import { CHAT_VIEW_CLASS, LIMIT_POPUP } from './chat-view-constants.ts';
import { createElement, DOM_ATTRIBUTE } from '../../shared/dom/element.ts';
import { createButton } from '../../shared/dom/buttons.ts';

const LIMIT_NOTICE =
  /limit|exceed|too (?:large|long|many)|larger than|quota|overload|out of (?:memory|space)|no space|could not (?:be )?(?:save|store)|disk space|maximum|context[_ ]length|context overflow|429|413|timed? out|timeout|truncat|retrying|context (?:window|budget)|resource warning|could not refresh/i;
const CONTENT_LIMIT =
  /truncat|cut off|too (?:large|long|many)|larger than|context[_ ](?:window|length|budget|limit|overflow)|(?:length|output|memory|result|attachment|token|line|character) limit|max(?:imum)?[ _-](?:lines|tokens|context|characters)|\b413\b/i;
const GRAPH_UNREADABLE_NOTICE = 'Attached notes omitted because the graph could not be read';
/** The popup shows markup, so a message must not contain any. */
const ANGLE_BRACKETS = /[<>]/g;
const MAX_POPUP_CHARS = 300;
let chatPopup: ((message: string) => void) | undefined;

export function onChatNotification(callback: (message: string) => void): void {
  chatPopup = callback;
}

let notify: ((message: string) => void) | undefined;

export function onContentLimit(callback: (message: string) => void): void {
  notify = callback;
}

// Keep exact messages in memory only. Reloading the plugin restores all popups.
const muted = new WeakMap<Document, Map<string, number>>();

export function isMutedNotice(doc: Document, message: string, replayTime?: number): boolean {
  const since = muted.get(doc)?.get(message);
  return since !== undefined && (replayTime === undefined || replayTime > since);
}

const visible = new WeakMap<Document, HTMLElement>();

type NoticeKind = 'popup' | 'transcript' | 'content' | 'limit' | 'ordinary';

/** Where a warning belongs. Old orchestrators and untyped provider errors still arrive as plain text. */
function noticeKind(message: string, code: WarningContext['code']): NoticeKind {
  const policy = code && WARNING_POLICY[code];
  if (policy === 'popup' || policy === 'transcript' || policy === 'content') return policy;
  if (policy) return 'limit';
  if (message.startsWith(GRAPH_UNREADABLE_NOTICE)) return 'transcript';
  if (CONTENT_LIMIT.test(message)) return 'content';

  return LIMIT_NOTICE.test(message) ? 'limit' : 'ordinary';
}

/** Only live events reach here. Keep the transcript as the permanent record. */
export function showLimitPopup(
  doc: Document,
  message: string,
  options: { force?: boolean; context: WarningContext },
): void {
  const kind = noticeKind(message, options.context.code);

  if (kind === 'popup') {
    chatPopup?.(message.replace(ANGLE_BRACKETS, '').slice(0, MAX_POPUP_CHARS));
    return;
  }

  if (kind === 'ordinary' && !options.force) {
    if (options.context.isError) recordWarning(message, options.context);

    return;
  }

  recordWarning(message, options.context);
  if (kind === 'transcript' || isMutedNotice(doc, message)) return;
  if (kind === 'content') notify?.(message);

  showPopup(doc, message);
}

/** One popup at a time: a new one takes the place of the last. */
function showPopup(doc: Document, message: string): void {
  visible.get(doc)?.remove();
  const popup = createPopup(doc, message);
  (doc.querySelector(LIMIT_POPUP.panel) ?? doc.body).append(popup);
  visible.set(doc, popup);
}

function mute(doc: Document, message: string): void {
  const messages = muted.get(doc) ?? new Map<string, number>();
  messages.set(message, Date.now());
  muted.set(doc, messages);
}

function createPopup(doc: Document, message: string): HTMLElement {
  const muteButton = createButton(doc, {
    className: CHAT_VIEW_CLASS.dismissLimit,
    label: LIMIT_POPUP.mute,
    title: LIMIT_POPUP.muteHint,
    onClick: () => {
      mute(doc, message);
      popup.remove();
    },
  });
  const dismissButton = createButton(doc, {
    className: CHAT_VIEW_CLASS.dismissLimit,
    label: LIMIT_POPUP.dismiss,
    onClick: () => popup.remove(),
  });
  const popup = createElement(doc, 'div', {
    className: CHAT_VIEW_CLASS.popup,
    attributes: { [DOM_ATTRIBUTE.role]: 'alert' },
    children: [
      createElement(doc, 'strong', { text: LIMIT_POPUP.title }),
      createElement(doc, 'div', { text: message }),
      createElement(doc, 'div', { className: CHAT_VIEW_CLASS.limitActions, children: [muteButton, dismissButton] }),
    ],
  });
  return popup;
}

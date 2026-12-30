import type { ImagePreferences } from '../../shared/markdown-renderer/types.ts';
import type { SkillRef } from '../../../../core/src/contracts/skills.ts';
import type { ChatAttachment, EditorPort, StoredMessage } from '../../contracts/plugin-contracts.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { classNames } from '../../shared/dom/class-names.ts';
import { setChildren, createElement, DOM_ATTRIBUTE, updateElement } from '../../shared/dom/element.ts';
import { createReportLink } from '../error-report-dialog/index.ts';
import { messageAttachments } from '../attachment-tray/index.ts';
import { usedSkills } from '../skill-picker/index.ts';
import { formatElapsedTime } from '../chat-view-utils.ts';
import { AnswerView } from './answer-view.ts';
import {
  CHAT_VIEW_CLASS,
  CHAT_VIEW_TEXT,
  EMPTY_CHAT_CLASS,
  EMPTY_CHAT_TEXT,
  MESSAGE_CLASS,
  MESSAGE_TEXT,
  SCROLL_END_TOLERANCE_PX,
} from './chat-view-constants.ts';
import { pinAction } from './pin-reply.ts';
import type { PinReply } from './pin-reply.ts';
import { EMPTY_CHAT_SUGGESTIONS } from './chat-suggestions-constants.ts';
import type { SwitchSuggestion } from './chat-suggestions-constants.ts';
import type { RunView } from './run-view.ts';
import { suggestionButton, switchSuggestion } from './suggestion-button.ts';

/** A long message overflows its box by more than rounding. */
const OVERFLOW_TOLERANCE_PX = 2;

export type UserMessage = {
  text: string;
  ts: number;
  attachments: readonly ChatAttachment[];
  /** Skills it was sent with. */
  skills?: readonly SkillRef[] | undefined;
  /** Just sent: it rises in once. */
  isFresh?: boolean;
};

export type TranscriptOptions = {
  doc: Document;
  editor: EditorPort;
  imagePreferences?: () => ImagePreferences;
  modelLabel: (provider: string | undefined, model: string | undefined) => string;
  /** A suggestion of the empty chat was picked. */
  onSuggestion: (prompt: string) => void;
  /** Start a new chat from this stored reply. Never rejects. */
  onBranch: (replyId: string) => Promise<void>;
  onPin: PinReply | undefined;
};

function messageText({ parts }: StoredMessage): string {
  return parts.map((part) => (part.type === 'text' ? part.text : '')).join('');
}

/** Why a reply ended early; empty when it ended by itself. */
function unusualEnd(stopReason = 'end'): string {
  return stopReason === 'end' ? '' : stopReason;
}

/** A chat's messages, runs and notices, with the button that jumps back to the newest. */
export class Transcript {
  readonly log: HTMLElement;
  readonly jump: HTMLButtonElement;
  readonly #options: TranscriptOptions;
  readonly #listeners = new AbortController();
  #empty: HTMLElement | null = null;
  #keptScrollTop: number | null = null;

  constructor(options: TranscriptOptions) {
    const { doc } = options;
    this.#options = options;
    // Streaming every token through a live region is disorienting. Runs announce their short
    // status instead, while the log stays normally readable and navigable.
    this.log = createElement(doc, 'div', {
      className: CHAT_VIEW_CLASS.log,
      attributes: {
        [DOM_ATTRIBUTE.role]: 'log',
        [DOM_ATTRIBUTE.ariaLive]: 'off',
        [DOM_ATTRIBUTE.ariaLabel]: CHAT_VIEW_TEXT.conversation,
      },
    });
    this.jump = createButton(doc, {
      className: CHAT_VIEW_CLASS.jump,
      label: CHAT_VIEW_TEXT.jump,
      title: CHAT_VIEW_TEXT.jumpTitle,
      onClick: () => this.scrollToEnd(),
      signal: this.#listeners.signal,
    });
    updateElement(this.jump, { hidden: true });
    this.log.addEventListener('scroll', () => this.#paintJump(), { signal: this.#listeners.signal });
    // A picture has no height until it is loaded. Its event does not bubble, so it is caught on the way down.
    this.log.addEventListener('load', (event) => this.#onPictureLoad(event), {
      capture: true,
      signal: this.#listeners.signal,
    });
  }

  get isBlank(): boolean {
    return this.log.childElementCount === 0;
  }

  /** The suggestions are on screen. */
  get showsSuggestions(): boolean {
    return this.#empty?.isConnected === true;
  }

  get isNearBottom(): boolean {
    return this.#distanceToEnd < SCROLL_END_TOLERANCE_PX.log;
  }

  get #distanceToEnd(): number {
    return this.log.scrollHeight - this.log.scrollTop - this.log.clientHeight;
  }

  /** Stays at the end if the view was there before the picture took its room. */
  #onPictureLoad({ target }: Event): void {
    const { clientHeight = 0 } = target as Partial<HTMLElement>;
    this.settleScroll(this.#distanceToEnd - clientHeight < SCROLL_END_TOLERANCE_PX.log);
  }

  clear(): void {
    this.#keptScrollTop = null;
    setChildren(this.log, []);
  }

  destroy(): void {
    this.#listeners.abort();
  }

  /** After something was drawn: follows it when `isFollowing`, otherwise offers the jump. */
  settleScroll(isFollowing: boolean): void {
    if (isFollowing) this.log.scrollTop = this.log.scrollHeight;

    this.#paintJump();
  }

  scrollToEnd(): void {
    this.settleScroll(true);
  }

  /** Moving a view in the DOM resets its scroll position. One at the bottom stays there, even in a smaller pane. */
  keepScroll(isVisible: boolean): void {
    if (!isVisible) return;

    this.#keptScrollTop = this.isNearBottom ? Infinity : this.log.scrollTop;
  }

  restoreScroll(): void {
    if (this.#keptScrollTop === null || !this.log.clientHeight) return;

    this.log.scrollTop = this.#keptScrollTop === Infinity ? this.log.scrollHeight : this.#keptScrollTop;

    this.#keptScrollTop = null;
  }

  addRun(run: RunView): void {
    this.log.append(run.root, run.answer.root);
  }

  /** A note from the panel itself, at the end of the chat. */
  addNotice(text: string): HTMLElement {
    const notice = this.createNotice(text);
    this.log.append(notice);
    return notice;
  }

  addError(text: string, at?: number): void {
    this.log.append(this.createError(text, at));
  }

  createNotice(text: string): HTMLElement {
    return createElement(this.#options.doc, 'div', { className: CHAT_VIEW_CLASS.notice, text });
  }

  /** `at` is when it happened, for an error drawn again later. */
  createError(text: string, at = Date.now()): HTMLElement {
    const { doc, editor } = this.#options;
    return createElement(doc, 'div', {
      className: CHAT_VIEW_CLASS.error,
      text,
      children: [createReportLink({ doc, openLink: editor.openExternal, at })],
    });
  }

  /** A compact request card. Long requests can be opened without pinning the whole transcript. */
  addUser(message: UserMessage): HTMLElement {
    const { doc } = this.#options;
    const box = this.#userBox(message);
    // Only what you just sent rises in, and only once: an animation runs again whenever an element is put back.
    const turn = createElement(doc, 'section', {
      className: classNames(MESSAGE_CLASS.userTurn, { [MESSAGE_CLASS.fresh]: message.isFresh === true }),
      attributes: { [DOM_ATTRIBUTE.ariaLabel]: MESSAGE_TEXT.yourRequest },
      children: [this.#userHead(message.ts), box],
    });
    turn.addEventListener('animationend', () => turn.classList.remove(MESSAGE_CLASS.fresh), {
      once: true,
      signal: this.#listeners.signal,
    });
    this.log.append(turn);
    box.classList.toggle(MESSAGE_CLASS.long, box.scrollHeight > box.clientHeight + OVERFLOW_TOLERANCE_PX);
    return turn;
  }

  /** `previous` is the message before it: a reply's request, for its time and sources. */
  addStored(message: StoredMessage, previous: StoredMessage | undefined): void {
    const text = messageText(message);

    if (message.role === 'user') {
      const attachments = message.parts.filter(
        (part) => part.type === 'file' || part.type === 'image' || part.type === 'pdf',
      );
      const { display = text, skills } = message.meta ?? {};
      this.addUser({ text: display, ts: message.ts, attachments, skills });
      return;
    }

    const { provider, model, stopReason, fast } = message.meta ?? {};
    const answer = new AnswerView(this.#options.doc, this.#options.editor, this.#options.imagePreferences);
    const sources = previous?.meta?.ragSources;
    answer.showMarkdown(text, sources);
    answer.showFooter({
      details: [
        this.#options.modelLabel(provider, model),
        previous?.role === 'user' ? formatElapsedTime(message.ts - previous.ts) : '',
        unusualEnd(stopReason),
      ],
      text,
      isFast: fast === true,
      sources,
      onBranch: () => this.#options.onBranch(message.id),
      onPin: pinAction(this.#options.onPin, message.id),
    });
    this.log.append(answer.root);
  }

  /** Avoid the terminal-like dead canvas before a chat has started. Suggestions only fill the box. */
  showSuggestions(pageTitle: string | undefined, forPage: SwitchSuggestion | null): void {
    const { doc, onSuggestion } = this.#options;
    const heading = pageTitle === undefined ? EMPTY_CHAT_TEXT.title : EMPTY_CHAT_TEXT.pageTitle(pageTitle);
    const copy = pageTitle === undefined ? EMPTY_CHAT_TEXT.copy : EMPTY_CHAT_TEXT.pageCopy;
    const options = { doc, onSuggestion, signal: this.#listeners.signal };
    const suggestions = [
      ...(forPage ? [switchSuggestion(options, forPage)] : []),
      ...EMPTY_CHAT_SUGGESTIONS.map((suggestion) => suggestionButton(options, suggestion)),
    ];
    this.#empty = createElement(doc, 'section', {
      className: EMPTY_CHAT_CLASS.root,
      children: [
        createElement(doc, 'h2', { className: EMPTY_CHAT_CLASS.title, text: heading }),
        createElement(doc, 'p', { className: EMPTY_CHAT_CLASS.copy, text: copy }),
        createElement(doc, 'div', { className: EMPTY_CHAT_CLASS.suggestions, children: suggestions }),
      ],
    });
    setChildren(this.log, [this.#empty]);
  }

  #userHead(ts: number): HTMLElement {
    const { doc } = this.#options;
    const time = new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return createElement(doc, 'div', {
      className: MESSAGE_CLASS.turnHead,
      children: [
        createElement(doc, 'span', { className: MESSAGE_CLASS.turnRole, text: MESSAGE_TEXT.you }),
        createElement(doc, 'time', { className: MESSAGE_CLASS.time, text: time }),
      ],
    });
  }

  #userBox({ text, attachments, skills }: UserMessage): HTMLElement {
    const { doc } = this.#options;
    const box = createElement(doc, 'div', {
      className: MESSAGE_CLASS.userMessage,
      children: [
        usedSkills(doc, skills),
        text !== '' && createElement(doc, 'div', { className: MESSAGE_CLASS.userText, text }),
        messageAttachments(doc, attachments),
      ],
    });
    box.addEventListener(
      'click',
      () => {
        const isSelecting = Boolean(doc.getSelection()?.toString());
        if (box.classList.contains(MESSAGE_CLASS.long) && !isSelecting) box.classList.toggle(MESSAGE_CLASS.open);
      },
      { signal: this.#listeners.signal },
    );
    return box;
  }

  #paintJump(): void {
    updateElement(this.jump, { hidden: this.isNearBottom });
  }
}

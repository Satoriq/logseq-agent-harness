import type { ProjectChoice } from '../../../../core/src/contracts/projects.ts';
import type { SkillRef } from '../../../../core/src/contracts/skills.ts';
import type { ChatAttachment } from '../../contracts/plugin-contracts.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, DOM_ATTRIBUTE, setAttributes, updateElement } from '../../shared/dom/element.ts';
import { icon } from '../../shared/icon-library/index.ts';
import { openMenu } from '../../shared/popup-menu/index.ts';
import type { MenuRow } from '../../shared/popup-menu/index.ts';
import { convertPdfs } from '../pdf-attachment.ts';
import { AttachmentTray } from '../attachment-tray/index.ts';
import type { ContextChips } from '../context-chips/index.ts';
import { DictationButton, insertDictatedText } from '../dictation-button/index.ts';
import type { DictationPort, MicrophoneHelp } from '../dictation-button/types.ts';
import { McpPicker } from '../mcp-picker/index.ts';
import type { McpServersPort } from '../mcp-picker/index.ts';
import type { ModelControls } from '../model-controls/index.ts';
import { ProjectPicker } from '../project-picker/index.ts';
import type { ProjectPickerOptions } from '../project-picker/index.ts';
import { SkillPicker, withSkillWords } from '../skill-picker/index.ts';
import type { SkillsPort } from '../skill-picker/index.ts';
import { COMPOSER_CLASS, COMPOSER_SIZE, COMPOSER_TEXT } from './chat-view-constants.ts';

const ACTION_ICON_SIZE = 14;

export type Draft = {
  text: string;
  attachments: readonly ChatAttachment[];
  /** Picked for this message only. */
  skills?: readonly SkillRef[];
  /** The chat's project when the message is sent. It stays with the tab, not with an unsent text. */
  project?: ProjectChoice;
};

export type ComposerOptions = {
  doc: Document;
  isBrowserLocal: boolean;
  controls: ModelControls;
  contextChips: ContextChips;
  /** Absent hides the mic. */
  dictation: { port: DictationPort; microphoneHelp: MicrophoneHelp } | null;
  /** Absent hides the skills in the + menu. */
  skills: SkillsPort | undefined;
  /** Absent hides the MCP servers there. */
  mcpServers: McpServersPort | undefined;
  project: Omit<ProjectPickerOptions, 'doc' | 'onPick' | 'onAsk'>;
  /** A question above the box must be answered first. */
  isHeld: () => boolean;
  /** Every change typed into the box. */
  onTyping: (() => void) | undefined;
  onSend: () => void;
  onStop: () => void;
  chatMenu: () => MenuRow[];
};

/**
 * The prompt, its actions, and the context/model choices as one composed control. Keeping the
 * metadata inside the same surface makes the next action obvious instead of leaving a detached
 * technical footer underneath the input.
 */
export class Composer {
  readonly root: HTMLElement;
  /** The project this chat belongs to. */
  readonly project: ProjectPicker;
  readonly #options: ComposerOptions;
  readonly #input: HTMLTextAreaElement;
  readonly #send: HTMLButtonElement;
  readonly #stop: HTMLButtonElement;
  /** Files staged in this composer. They are sent only when Send is pressed. */
  readonly #attachments: AttachmentTray;
  /** Skills picked for the next message. */
  readonly #skills: SkillPicker;
  readonly #mcp: McpPicker;
  /** The mic, when browser-local speech is available: dictated text goes into the draft. */
  readonly #dictation: DictationButton | null;
  readonly #listeners = new AbortController();
  #preparing = false;

  constructor(options: ComposerOptions, dropZone: HTMLElement) {
    const { doc, dictation } = options;
    this.#options = options;
    this.#attachments = new AttachmentTray({ doc, imagesOnly: options.isBrowserLocal, onChange: () => this.refresh() });
    this.#skills = new SkillPicker({
      doc,
      port: options.skills,
      onChange: () => this.refresh(),
      onPick: () => this.focus(),
    });
    this.#mcp = new McpPicker({ doc, port: options.mcpServers, isBrowserLocal: options.isBrowserLocal });
    this.project = new ProjectPicker({
      ...{ doc, ...options.project },
      onPick: () => this.focus(),
      onAsk: (text) => this.#ask(text),
    });
    this.#input = this.#createInput();
    this.#dictation =
      dictation && new DictationButton({ doc, ...dictation, onText: (text) => this.#insertDictation(text) });
    this.#send = createButton(doc, {
      className: COMPOSER_CLASS.send,
      title: COMPOSER_TEXT.send,
      icon: icon(doc, 'up', ACTION_ICON_SIZE),
      onClick: options.onSend,
      signal: this.#listeners.signal,
    });
    this.#stop = createButton(doc, {
      className: COMPOSER_CLASS.stop,
      title: COMPOSER_TEXT.stop,
      icon: icon(doc, 'stop'),
      onClick: options.onStop,
      signal: this.#listeners.signal,
    });
    this.root = this.#createRoot(doc, options);
    this.#attachments.acceptPastedImages(this.#input);
    this.#attachments.acceptDrops(dropZone, this.root);
    // The pointer comes here before it reaches the + button, so its menu has its lists when it opens.
    this.root.addEventListener('pointerenter', () => this.#preloadMenu(), { signal: this.#listeners.signal });
    this.root.addEventListener('focusin', () => this.#preloadMenu(), { signal: this.#listeners.signal });
    this.setBusy(false);
    this.setCancelling(false);
  }

  #createRoot(doc: Document, options: ComposerOptions) {
    return createElement(doc, 'div', {
      className: COMPOSER_CLASS.root,
      children: [
        createElement(doc, 'div', {
          className: COMPOSER_CLASS.chips,
          children: [this.project.root, options.contextChips.root, this.#skills.root],
        }),
        this.#attachments.root,
        this.#input,
        this.#attachments.notice,
        this.#dictation?.notice,
        this.#createActions(),
      ],
    });
  }
  #preloadMenu(): void {
    for (const part of [this.#skills, this.#mcp, this.project]) void part.preload();
  }

  get draft(): Draft {
    const { picked } = this.#skills;
    const { choice } = this.project;
    return {
      text: this.#input.value.trim(),
      attachments: [...this.#attachments.items],
      ...(picked.length > 0 ? { skills: picked } : {}),
      ...(choice === undefined ? {} : { project: choice }),
    };
  }

  get #hasQuestion(): boolean {
    return this.#input.value.trim() !== '' || this.#skills.picked.length > 0;
  }

  /** Nothing is typed, picked or attached. */
  get isEmpty(): boolean {
    return !this.#hasQuestion && this.#attachments.items.length === 0;
  }

  get isFocused(): boolean {
    return this.#options.doc.activeElement === this.#input;
  }

  /** A message could go now, as far as the box itself is concerned. */
  get isReady(): boolean {
    if (this.#options.isBrowserLocal && !this.#hasQuestion) return false;

    return !this.#preparing && !this.isEmpty && !this.#options.isHeld() && !this.#attachments.isReading;
  }

  /** What is sent for a draft. Keep the original draft intact if conversion fails or the user edits it during rendering. */
  async prepareDraft(draft: Draft): Promise<Draft | null> {
    const { controls, doc } = this.#options;
    const { providerId, modelId, provider } = controls;

    if (provider?.pdfInput || !draft.attachments.some((item) => item.type === 'pdf')) {
      return withSkillWords(draft);
    }

    this.#preparing = true;
    this.refresh();
    const images = providerId === 'codex' && provider?.imageInput === true;
    this.explain(images ? 'Rendering PDF pages for Codex…' : 'Extracting PDF text…');

    try {
      const attachments = await convertPdfs(draft.attachments, { doc, images });
      this.#attachments.setNotice(null);
      if (!this.#sameDraft(draft, providerId, modelId)) return null;

      return withSkillWords({ ...draft, attachments });
    } catch (error) {
      this.explain(error instanceof Error ? error.message : 'Could not prepare this PDF.');
      return null;
    } finally {
      this.#preparing = false;
      this.refresh();
    }
  }

  #sameDraft(draft: Draft, providerId: string, modelId: string): boolean {
    const { controls } = this.#options;
    const current = this.draft;
    return (
      !this.#listeners.signal.aborted &&
      !this.#options.isHeld() &&
      !this.#attachments.isReading &&
      providerId === controls.providerId &&
      modelId === controls.modelId &&
      current.text === draft.text &&
      current.skills === draft.skills &&
      current.project === draft.project &&
      current.attachments.length === draft.attachments.length &&
      current.attachments.every((item, index) => item === draft.attachments[index])
    );
  }

  focus(): void {
    this.#input.focus();
  }

  clear(): void {
    this.setText('');
    this.#skills.replace([]);
    this.#attachments.clear();
  }

  setText(text: string): void {
    this.#input.value = text;
    this.refresh();
  }

  /** Puts back a message that couldn't be sent. */
  restore({ text, attachments, skills = [] }: Draft): void {
    this.setText(text);
    this.#skills.replace(skills);
    this.#attachments.replace(attachments);
  }

  /** What is typed already stays, with the question after it. */
  #ask(text: string): void {
    this.setText([this.#input.value.trim(), text].filter(Boolean).join('\n'));
    this.focus();
  }

  explain(notice: string): void {
    this.#attachments.setNotice(notice);
  }

  setBusy(isBusy: boolean): void {
    const { isBrowserLocal } = this.#options;
    // Sending while one reply runs adds a FIFO request; Stop still affects only the active one.
    updateElement(this.#stop, { hidden: !isBusy });
    this.#send.hidden = isBrowserLocal && isBusy;
    this.#input.disabled = isBrowserLocal && isBusy;
    this.#input.placeholder =
      COMPOSER_TEXT.placeholder[isBrowserLocal ? 'browserLocal' : 'orchestrator'][isBusy ? 'busy' : 'idle'];
    this.refresh();
  }

  get isDictating(): boolean {
    return this.#dictation?.isActive === true;
  }

  /** Resolves when the mic is on, or when it is off and the text is in the box. */
  async toggleMicrophone(): Promise<void> {
    await this.#dictation?.toggle();
  }

  setCancelling(isCancelling: boolean): void {
    this.#stop.classList.toggle(COMPOSER_CLASS.cancelling, isCancelling);
    this.#stop.disabled = isCancelling;
    updateElement(this.#stop, { title: isCancelling ? COMPOSER_TEXT.cancelling : COMPOSER_TEXT.stop });
    setAttributes(this.#stop, {
      [DOM_ATTRIBUTE.ariaLabel]: isCancelling ? COMPOSER_TEXT.cancellingLabel : COMPOSER_TEXT.stop,
      [DOM_ATTRIBUTE.ariaBusy]: String(isCancelling),
    });
  }

  refresh(): void {
    this.#send.disabled = !this.isReady;
    this.#resizeInput();
  }

  destroy(): void {
    this.#listeners.abort();
    this.project.destroy();
    this.#skills.destroy();
    this.#attachments.destroy();
    this.#dictation?.destroy();
  }

  #createInput(): HTMLTextAreaElement {
    const { doc, isBrowserLocal, onSend } = this.#options;
    const input = createElement(doc, 'textarea', {
      className: COMPOSER_CLASS.input,
      title: COMPOSER_TEXT.inputTitle[isBrowserLocal ? 'browserLocal' : 'orchestrator'],
    });
    input.rows = 2;
    input.addEventListener(
      'input',
      () => {
        this.refresh();
        this.#options.onTyping?.();
      },
      { signal: this.#listeners.signal },
    );
    input.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
          event.preventDefault();
          onSend();
        } else if (event.key === 'Escape') input.blur();
      },
      { signal: this.#listeners.signal },
    );
    return input;
  }

  #gap(): HTMLElement {
    return createElement(this.#options.doc, 'span', { className: COMPOSER_CLASS.gap });
  }

  /** One row under the prompt: attach, search, the chat's choices, then fast, dictation, stop and send. */
  #createActions(): HTMLElement {
    const { doc, controls } = this.#options;
    const more = createButton(doc, {
      className: COMPOSER_CLASS.moreButton,
      title: COMPOSER_TEXT.more,
      icon: icon(doc, 'plus'),
      onClick: () => openMenu(more, this.#menuRows(more)),
      signal: this.#listeners.signal,
    });

    return createElement(doc, 'div', {
      className: COMPOSER_CLASS.actions,
      children: [
        more,
        controls.searchSettings,
        this.#createChoices(),
        controls.fast,
        this.#dictation?.root,
        this.#stop,
        this.#send,
      ],
    });
  }

  #menuRows(anchor: HTMLElement): MenuRow[] {
    return [
      ...this.#skills.menuRows(anchor),
      ...this.#mcp.menuRows(anchor),
      ...this.project.menuRows(anchor),
      ...this.#options.chatMenu(),
    ];
  }

  #createChoices(): HTMLElement {
    const { doc, controls, contextChips } = this.#options;
    const { engine, model, effort, settings } = controls;
    return createElement(doc, 'div', {
      className: COMPOSER_CLASS.choices,
      children: [engine, contextChips.slot, this.#gap(), model, effort, settings],
    });
  }

  /** Puts dictated text at the caret, as if typed. */
  #insertDictation(text: string): void {
    const input = this.#input;
    const draft = insertDictatedText(
      { value: input.value, start: input.selectionStart, end: input.selectionEnd },
      text,
    );
    input.value = draft.value;
    input.focus();
    input.setSelectionRange(draft.caret, draft.caret);
    this.refresh();
  }

  /** Let drafts grow to six lines, then scroll only inside the textarea. */
  #resizeInput(): void {
    const { style } = this.#input;
    style.height = 'auto';
    const lineHeight = this.#options.doc.defaultView?.getComputedStyle(this.#input).lineHeight ?? '';
    const line = Number.parseFloat(lineHeight) || COMPOSER_SIZE.fallbackLineHeightPx;
    const maximum = line * COMPOSER_SIZE.maxLines + COMPOSER_SIZE.verticalPaddingPx;
    const needed = this.#input.scrollHeight;
    style.height = `${Math.min(needed, maximum)}px`;
    style.overflowY = needed > maximum ? 'auto' : 'hidden';
  }
}

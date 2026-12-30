import type { ImagePreferences } from '../../shared/markdown-renderer/types.ts';
import type { EditorPort, ProviderInfo, RagSource } from '../../contracts/plugin-contracts.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { copyText } from '../../shared/dom/clipboard.ts';
import { createElement, DOM_ATTRIBUTE, setChildren } from '../../shared/dom/element.ts';
import { icon } from '../../shared/icon-library/index.ts';
import { CitedBlocks } from '../../shared/markdown-renderer/cited-blocks.ts';
import { MarkdownStream, renderMarkdown } from '../../shared/markdown-renderer/index.ts';
import { AnswerSources } from './answer-sources.ts';
import { CHAT_ICON_SIZE_PX, MESSAGE_CLASS, MESSAGE_TEXT } from './chat-view-constants.ts';

const CLI_PROVIDER_ID = /^(?:claude|codex)$/iu;
const COPIED_ICON_MS = 1_200;
const DETAIL_SEPARATOR = ' · ';

/** The quiet line under a reply. */
export type ReplyFooter = {
  /** How it was made; empty parts are left out. */
  details: readonly string[];
  /** What Copy copies; no button when there is nothing to copy. */
  text: string;
  isFast?: boolean;
  sources?: readonly RagSource[] | undefined;
  /** Starts a new chat from this reply; absent when the reply was not stored. */
  onBranch?: (() => Promise<void>) | undefined;
  /** Pins this reply and says whether that worked; absent where nothing watches pinned answers. */
  onPin?: (() => Promise<boolean>) | undefined;
};

/** "Opus 5.5 · CLI", or "gemma4:12b · local": how a reply was made. */
export function replyModelLabel(
  providers: readonly ProviderInfo[],
  providerId: string | undefined,
  modelId: string | undefined,
): string {
  const provider = providers.find((candidate) => candidate.id === providerId);
  const model = provider?.models.find((candidate) => candidate.id === modelId);
  const label = model?.label ?? modelId ?? providerId ?? '';
  if (provider?.locality === 'local') return MESSAGE_TEXT.localModel(label);

  // Claude and Codex run through their CLIs on this Mac; the web switch is shown by its own steps.
  return provider && CLI_PROVIDER_ID.test(provider.id) ? MESSAGE_TEXT.cliModel(label) : label;
}

/** One reply with its actions, model, time and sources underneath. */
export class AnswerView {
  readonly root: HTMLElement;
  readonly #doc: Document;
  readonly #editor: EditorPort;
  readonly #body: HTMLElement;
  readonly #foot: HTMLElement;
  readonly #sources: AnswerSources;
  #stream?: MarkdownStream | undefined;
  #cited = new CitedBlocks();

  readonly #imagePreferences: (() => ImagePreferences) | undefined;

  constructor(doc: Document, editor: EditorPort, imagePreferences?: () => ImagePreferences) {
    this.#imagePreferences = imagePreferences;
    this.#doc = doc;
    this.#editor = editor;
    this.#body = createElement(doc, 'div', { className: MESSAGE_CLASS.body });
    this.#sources = new AnswerSources(doc, editor);
    this.#foot = createElement(doc, 'div', { className: MESSAGE_CLASS.replyFooter });
    this.root = createElement(doc, 'section', {
      className: MESSAGE_CLASS.answer,
      attributes: { [DOM_ATTRIBUTE.ariaLabel]: MESSAGE_TEXT.agentResponse },
      children: [this.#body, this.#foot],
    });
  }

  appendMarkdown(delta: string, sources: readonly RagSource[]): void {
    if (!delta) return;

    this.root.hidden = false;
    this.#stream ??= new MarkdownStream();
    this.#stream.append(this.#body, { doc: this.#doc, editor: this.#editor, sources }, delta);
  }

  showMarkdown(text: string, sources?: readonly RagSource[]): void {
    this.#stream = undefined;
    this.#cited = new CitedBlocks();
    setChildren(this.#body, [
      renderMarkdown(
        {
          doc: this.#doc,
          editor: this.#editor,
          sources,
          cited: this.#cited,
          imagePreferences: this.#imagePreferences?.(),
        },
        text,
      ),
    ]);
  }

  showFooter({ details, text, isFast = false, sources = [], onBranch, onPin }: ReplyFooter): void {
    setChildren(this.#foot, [
      text !== '' && onBranch !== undefined && this.#branchButton(onBranch),
      isFast && icon(this.#doc, 'bolt', CHAT_ICON_SIZE_PX.fast),
      createElement(this.#doc, 'span', {
        className: MESSAGE_CLASS.replyDetails,
        text: details.filter(Boolean).join(DETAIL_SEPARATOR),
      }),
      text !== '' && onPin !== undefined && this.#pinButton(onPin),
      text !== '' && this.#copyButton(text),
      this.#sources.createList(this.#cited, sources),
    ]);
  }

  #copyButton(text: string): HTMLButtonElement {
    const copyIcon = (): SVGSVGElement => icon(this.#doc, 'copy', CHAT_ICON_SIZE_PX.replyAction);

    const copy = async (): Promise<void> => {
      if (!(await copyText(this.#doc, text))) return;

      setChildren(button, [icon(this.#doc, 'check', CHAT_ICON_SIZE_PX.replyAction)]);
      setTimeout(() => setChildren(button, [copyIcon()]), COPIED_ICON_MS);
    };

    const button = createButton(this.#doc, {
      className: MESSAGE_CLASS.replyAction,
      title: MESSAGE_TEXT.copy,
      icon: copyIcon(),
      onClick: () => void copy(),
    });
    return button;
  }

  #pinButton(onPin: () => Promise<boolean>): HTMLButtonElement {
    const pin = async (): Promise<void> => {
      button.disabled = true;
      const isPinned = await onPin();
      button.disabled = isPinned;
      if (isPinned) setChildren(button, [icon(this.#doc, 'check', CHAT_ICON_SIZE_PX.replyAction)]);
    };

    const button = createButton(this.#doc, {
      className: MESSAGE_CLASS.replyAction,
      title: MESSAGE_TEXT.pin,
      icon: icon(this.#doc, 'pin', CHAT_ICON_SIZE_PX.replyAction),
      onClick: () => void pin(),
    });
    return button;
  }

  #branchButton(onBranch: () => Promise<void>): HTMLButtonElement {
    const branch = async (): Promise<void> => {
      // One press makes one chat, however long the engine takes.
      button.disabled = true;
      await onBranch();
      button.disabled = false;
    };

    const button = createButton(this.#doc, {
      className: MESSAGE_CLASS.branch,
      title: MESSAGE_TEXT.branch,
      icon: icon(this.#doc, 'branch', CHAT_ICON_SIZE_PX.replyAction),
      onClick: () => void branch(),
    });
    return button;
  }
}

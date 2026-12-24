import { isUuid } from '../../../../core/src/shared/guards.ts';
import type { EditorPort, ProviderInfo, RagSource } from '../../contracts/plugin-contracts.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { copyText } from '../../shared/dom/clipboard.ts';
import { createElement, DOM_ATTRIBUTE, setAttributes, setChildren, updateElement } from '../../shared/dom/element.ts';
import { icon } from '../../shared/icon-library/index.ts';
import { CitedBlocks, openCitedBlock } from '../../shared/markdown-renderer/cited-blocks.ts';
import type { CitedBlock } from '../../shared/markdown-renderer/cited-blocks.ts';
import { renderMarkdown } from '../../shared/markdown-renderer/index.ts';
import { CHAT_ICON_SIZE_PX, CHAT_VIEW_CLASS, MESSAGE_CLASS, MESSAGE_TEXT } from './chat-view-constants.ts';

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
  #cited: readonly CitedBlock[] = [];

  constructor(doc: Document, editor: EditorPort) {
    this.#doc = doc;
    this.#editor = editor;
    this.#body = createElement(doc, 'div', { className: MESSAGE_CLASS.body });
    this.#foot = createElement(doc, 'div', { className: MESSAGE_CLASS.replyFooter });
    this.root = createElement(doc, 'section', {
      className: MESSAGE_CLASS.answer,
      attributes: { [DOM_ATTRIBUTE.ariaLabel]: MESSAGE_TEXT.agentResponse },
      children: [this.#body, this.#foot],
    });
  }

  /** Plain text while streaming; Markdown at the end. An answer without text is not shown. */
  showPlain(text: string): void {
    updateElement(this.#body, { className: MESSAGE_CLASS.streamingBody, text });
    updateElement(this.root, { hidden: text === '' });
  }

  showMarkdown(text: string, sources?: readonly RagSource[]): void {
    updateElement(this.#body, { className: MESSAGE_CLASS.body });
    const cited = new CitedBlocks();
    setChildren(this.#body, [renderMarkdown({ doc: this.#doc, editor: this.#editor, sources, cited }, text)]);
    this.#cited = cited.list;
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
      this.#sourceList(sources),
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

  /** The cited notes with their numbers, then what was found but not cited. */
  #sourceList(rawSources: readonly RagSource[]): HTMLElement | null {
    // Source labels come from the bridge, but validate ids at the UI boundary before navigation.
    const found = rawSources.filter((source) => isUuid(source.uuid) && typeof source.label === 'string');
    const citedUuids = new Set(this.#cited.map(({ uuid }) => uuid));
    const others = found.filter((source) => !citedUuids.has(source.uuid.toLowerCase()));
    const count = this.#cited.length + others.length;
    if (count === 0) return null;

    const heading = createButton(this.#doc, {
      className: MESSAGE_CLASS.sourcesTitle,
      title: MESSAGE_TEXT.sourcesTitle,
      content: [
        this.#doc.createTextNode(MESSAGE_TEXT.sourceCount(count)),
        icon(this.#doc, 'chevron', CHAT_ICON_SIZE_PX.chevron),
      ],
      onClick: () => {
        const isCollapsed = list.classList.toggle(CHAT_VIEW_CLASS.collapsed);
        setAttributes(heading, { [DOM_ATTRIBUTE.ariaExpanded]: String(!isCollapsed) });
      },
    });
    setAttributes(heading, { [DOM_ATTRIBUTE.ariaExpanded]: 'false' });
    const list = createElement(this.#doc, 'div', {
      className: MESSAGE_CLASS.sources,
      attributes: { [DOM_ATTRIBUTE.ariaLabel]: MESSAGE_TEXT.sources },
      children: [
        heading,
        ...this.#cited.map((cited) => this.#citedButton(cited, found)),
        ...others.map((source) => this.#sourceButton(source)),
      ],
    });
    return list;
  }

  /** Shows what is known at once, and the note's own words as soon as Logseq has looked them up. */
  #citedButton({ number, uuid }: CitedBlock, found: readonly RagSource[]): HTMLButtonElement {
    const known = found.find((source) => source.uuid.toLowerCase() === uuid);
    const button = createButton(this.#doc, {
      className: MESSAGE_CLASS.source,
      label: MESSAGE_TEXT.citedSource(number, known ? MESSAGE_TEXT.source(known) : MESSAGE_TEXT.unknownCitation),
      onClick: () => void openCitedBlock(this.#editor, uuid),
    });

    const showLabel = async (): Promise<void> => {
      if (!this.#editor.citedBlock) return;

      const label = (await this.#editor.citedBlock(uuid))?.label ?? MESSAGE_TEXT.missingCitation;
      updateElement(button, { text: MESSAGE_TEXT.citedSource(number, label), title: label });
    };

    // Without an answer from Logseq, the first label stays.
    void showLabel().catch(() => undefined);
    return button;
  }

  #sourceButton(source: RagSource): HTMLButtonElement {
    return createButton(this.#doc, {
      className: MESSAGE_CLASS.source,
      label: MESSAGE_TEXT.source(source),
      title: MESSAGE_TEXT.openSource(source),
      onClick: () => this.#editor.openBlock(source.uuid.toLowerCase()),
    });
  }
}

import { isUuid } from '../../../../core/src/shared/guards.ts';
import type { CitedBlockPlace, EditorPort, RagSource } from '../../contracts/plugin-contracts.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, DOM_ATTRIBUTE, setAttributes, updateElement } from '../../shared/dom/element.ts';
import { icon } from '../../shared/icon-library/index.ts';
import { openCitedBlock } from '../../shared/markdown-renderer/cited-blocks.ts';
import type { CitedBlock, CitedBlocks } from '../../shared/markdown-renderer/cited-blocks.ts';
import { pictureButton } from '../../shared/markdown-renderer/note-picture.ts';
import { CHAT_ICON_SIZE_PX, CHAT_VIEW_CLASS, MESSAGE_CLASS, MESSAGE_TEXT } from './chat-view-constants.ts';

type CitedPlace = CitedBlock & { place: Promise<CitedBlockPlace | null> };
type FoundSource = { source: RagSource; button: HTMLButtonElement };

/** Only explicit picture embeds appear in the answer. Citation previews belong inside Sources. */
export class AnswerSources {
  readonly #doc: Document;
  readonly #editor: EditorPort;

  constructor(doc: Document, editor: EditorPort) {
    this.#doc = doc;
    this.#editor = editor;
  }

  /** The cited notes with their numbers, then what was found but not cited. */
  createList(citedBlocks: CitedBlocks, rawSources: readonly RagSource[]): HTMLElement | null {
    // Source labels come from the orchestrator, but validate ids at the UI boundary before navigation.
    const found = rawSources.filter((source) => isUuid(source.uuid) && typeof source.label === 'string');
    const cited = citedBlocks.list.map((block) => ({ ...block, place: this.#placeOf(block.uuid) }));
    const citedUuids = new Set(cited.map(({ uuid }) => uuid));
    const others = found
      .filter((source) => !citedUuids.has(source.uuid.toLowerCase()))
      .map((source) => ({ source, button: this.#sourceButton(source) }));
    if (cited.length + others.length === 0) return null;

    const list = createElement(this.#doc, 'div', {
      className: MESSAGE_CLASS.sources,
      attributes: { [DOM_ATTRIBUTE.ariaLabel]: MESSAGE_TEXT.sources },
      children: [...cited.map((block) => this.#citedButton(block, found)), ...others.map(({ button }) => button)],
    });
    list.prepend(this.#heading(list, others));
    return list;
  }

  #heading(list: HTMLElement, others: readonly FoundSource[]): HTMLButtonElement {
    let isLookedUp = false;
    const heading = createButton(this.#doc, {
      className: MESSAGE_CLASS.sourcesTitle,
      title: MESSAGE_TEXT.sourcesTitle,
      content: [
        this.#doc.createTextNode(MESSAGE_TEXT.sourceCount(list.childElementCount)),
        icon(this.#doc, 'chevron', CHAT_ICON_SIZE_PX.chevron),
      ],
      onClick: () => {
        const isCollapsed = list.classList.toggle(CHAT_VIEW_CLASS.collapsed);
        setAttributes(heading, { [DOM_ATTRIBUTE.ariaExpanded]: String(!isCollapsed) });
        if (isLookedUp) return;

        // Only for a list that is opened: a long chat has many replies.
        isLookedUp = true;
        for (const other of others) void this.#addPicture(other);
      },
    });
    setAttributes(heading, { [DOM_ATTRIBUTE.ariaExpanded]: 'false' });
    return heading;
  }

  async #placeOf(uuid: string): Promise<CitedBlockPlace | null> {
    return (await this.#editor.citedBlock?.(uuid)) ?? null;
  }

  /** Puts a picture that the search found before its name. */
  async #addPicture({ source, button }: FoundSource): Promise<void> {
    const place = await this.#placeOf(source.uuid.toLowerCase()).catch(() => null);
    const description = MESSAGE_TEXT.source(source);
    const picture = this.#picture(place, { description, className: MESSAGE_CLASS.sourcePicture });
    if (picture) button.before(picture);
  }

  #picture(place: CitedBlockPlace | null, look: { description: string; className: string }): HTMLButtonElement | null {
    const url = place?.pictureUrl;
    return url === undefined ? null : pictureButton(this.#doc, { url, ...look });
  }

  /** Shows what is known at once, and the note's own words as soon as Logseq has looked them up. */
  #citedButton({ number, uuid, place }: CitedPlace, found: readonly RagSource[]): HTMLButtonElement {
    const known = found.find((source) => source.uuid.toLowerCase() === uuid);
    const button = createButton(this.#doc, {
      className: MESSAGE_CLASS.source,
      label: MESSAGE_TEXT.citedSource(number, known ? MESSAGE_TEXT.source(known) : MESSAGE_TEXT.unknownCitation),
      onClick: () => void openCitedBlock(this.#editor, uuid),
    });

    const showLabel = async (): Promise<void> => {
      if (!this.#editor.citedBlock) return;

      const resolved = await place;
      const label = resolved?.label ?? MESSAGE_TEXT.missingCitation;
      const picture = this.#picture(resolved, {
        description: MESSAGE_TEXT.citedSource(number, label),
        className: MESSAGE_CLASS.sourcePicture,
      });
      if (picture) button.before(picture);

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

import { classNames } from '../shared/dom/class-names.ts';
import { Component } from '../shared/dom/component.ts';
import { anchoredOverlayPosition } from '../shared/dom/anchored-overlay.ts';
import { setChildren, createElement, DOM_ATTRIBUTE, isNode, setAttributes } from '../shared/dom/element.ts';
import { icon } from '../shared/icon-library/index';
import { closeMenu } from '../shared/popup-menu/index.ts';
import { POPUP_MENU_CLASS } from '../shared/popup-menu/popup-menu-constants.ts';
import type { ContextPreferences, OpenPage, SidebarPage } from '../contracts/plugin-contracts';
import { ContextConversation } from './context-conversation.ts';
import type { ConversationContext } from './context-conversation.ts';
import { contextSection, contextText } from './context-fields.ts';
import {
  CONTEXT_POPOVER_CLASS,
  CONTEXT_POPOVER_KEY,
  CONTEXT_POPOVER_LAYOUT,
  CONTEXT_POPOVER_ROLE,
  CONTEXT_POPOVER_TEXT,
} from './context-popover-constants.ts';
import { SearchScopePicker } from './search-scope-picker.ts';
import type { ScopePicker } from './search-scope-picker.ts';

export type CurrentContextPage = OpenPage | null;

export type ContextPopoverOptions = {
  document: Document;
  host: HTMLElement;
  anchor: HTMLButtonElement;
  currentPage: CurrentContextPage;
  scopePicker?: ScopePicker;
  preferences: ContextPreferences;
  rightSidebarPages: () => Promise<SidebarPage[]>;
  onChange: (preferences: ContextPreferences) => void;
  onClose?: () => void;
  /** The chat's own context: its latest use, and a way to compress it when the model can. */
  conversation?: ConversationContext;
};

type ToggleOptions = { label: string; detail: string; on: boolean; onToggle: () => void };

function createContextPopoverRoot(document: Document): HTMLElement {
  return createElement(document, 'section', {
    className: CONTEXT_POPOVER_CLASS.root,
    tabIndex: -1,
    attributes: {
      [DOM_ATTRIBUTE.role]: CONTEXT_POPOVER_ROLE.dialog,
      [DOM_ATTRIBUTE.ariaLabel]: CONTEXT_POPOVER_TEXT.dialogLabel,
    },
  });
}

/** A purpose-built source picker with lifecycle-owned listeners and asynchronous right-sidebar discovery. */
class ContextPopover extends Component {
  readonly #options: ContextPopoverOptions;
  readonly #document: Document;
  readonly #host: HTMLElement;
  readonly #anchor: HTMLButtonElement;
  /** These keep their own state, so they are made once. */
  readonly #conversation: HTMLElement | null;
  readonly #scope: HTMLElement | null;
  #sources?: HTMLElement;
  #preferences: ContextPreferences;
  #rightPages: SidebarPage[] | null = null;
  #closed = false;

  constructor(options: ContextPopoverOptions) {
    super(createContextPopoverRoot(options.document));
    this.#options = options;
    this.#document = options.document;

    this.#host = options.host;
    this.#anchor = options.anchor;
    this.#preferences = { ...options.preferences };
    const { document: doc, scopePicker, conversation } = options;
    const place = { doc, signal: this.signal, onLayout: () => this.#position() };
    this.#conversation = conversation ? new ContextConversation({ conversation, ...place }).root : null;
    this.#scope = scopePicker ? new SearchScopePicker({ ...scopePicker, ...place }).root : null;
  }

  mount(): void {
    this.#host.appendChild(this.root);
    this.#anchor.classList.add(CONTEXT_POPOVER_CLASS.anchorOpen);
    this.#setAnchorExpanded(true);
    this.#render();
    this.#listenForDismissal();
    this.#loadRightSidebarPages();
  }

  close(): void {
    if (this.#closed) return;

    this.#closed = true;
    closeMenu();
    this.destroy();
    this.root.remove();
    this.#anchor.classList.remove(CONTEXT_POPOVER_CLASS.anchorOpen);
    this.#setAnchorExpanded(false);
    this.#options.onClose?.();
  }

  #setAnchorExpanded(expanded: boolean): void {
    setAttributes(this.#anchor, { [DOM_ATTRIBUTE.ariaExpanded]: String(expanded) });
  }

  #listenForDismissal(): void {
    this.#document.addEventListener('keydown', (event) => this.#handleKeydown(event), {
      capture: true,
      signal: this.signal,
    });
    setTimeout(() => {
      if (this.signal.aborted) return;

      this.#document.addEventListener('pointerdown', (event) => this.#handleOutsidePointer(event), {
        capture: true,
        signal: this.signal,
      });
    }, CONTEXT_POPOVER_LAYOUT.outsideListenerDelayMs);
  }

  #handleOutsidePointer(event: PointerEvent): void {
    const target = event.target;
    if (!isNode(target) || this.#openMenu()?.contains(target)) return;
    if (!this.root.contains(target) && !this.#anchor.contains(target)) this.close();
  }

  #handleKeydown(event: KeyboardEvent): void {
    // Escape closes an open list of choices first.
    if (event.key !== CONTEXT_POPOVER_KEY.close || this.#openMenu()) return;

    event.preventDefault();
    event.stopPropagation();
    this.close();
    this.#anchor.focus();
  }

  /** A list of choices opens on the panel, beside this window. */
  #openMenu(): Element | null {
    return this.#host.querySelector(`.${POPUP_MENU_CLASS.root}`);
  }

  #createToggle(options: ToggleOptions): HTMLButtonElement {
    const words = createElement(this.#document, 'span', {
      className: CONTEXT_POPOVER_CLASS.toggleWords,
      children: [
        createElement(this.#document, 'span', { className: CONTEXT_POPOVER_CLASS.toggleName, text: options.label }),
        createElement(this.#document, 'span', { className: CONTEXT_POPOVER_CLASS.toggleHint, text: options.detail }),
      ],
    });
    const switchIndicator = createElement(this.#document, 'span', {
      className: classNames(CONTEXT_POPOVER_CLASS.switch, { [CONTEXT_POPOVER_CLASS.switchOn]: options.on }),
    });
    const button = createElement(this.#document, 'button', {
      className: CONTEXT_POPOVER_CLASS.toggle,
      attributes: {
        [DOM_ATTRIBUTE.type]: 'button',
        [DOM_ATTRIBUTE.role]: CONTEXT_POPOVER_ROLE.switch,
        [DOM_ATTRIBUTE.ariaChecked]: String(options.on),
      },
      children: [words, switchIndicator],
    });
    button.addEventListener('click', options.onToggle, { signal: this.signal });
    return button;
  }

  #createSource(value: string): HTMLElement {
    return createElement(this.#document, 'div', {
      className: CONTEXT_POPOVER_CLASS.source,
      title: value,
      children: [
        icon(this.#document, 'page', CONTEXT_POPOVER_LAYOUT.sourceIconSize),
        contextText(this.#document, CONTEXT_POPOVER_CLASS.sourceValue, value),
      ],
    });
  }

  #render(): void {
    const sources = this.#sourceSections();
    if (this.#sources) this.#sources.replaceWith(sources);
    else setChildren(this.root, [this.#createHeading(), this.#conversation, sources, this.#scope]);

    this.#sources = sources;

    this.#position();
  }

  #createHeading(): HTMLElement {
    return createElement(this.#document, 'header', {
      className: CONTEXT_POPOVER_CLASS.heading,
      children: [contextText(this.#document, CONTEXT_POPOVER_CLASS.title, CONTEXT_POPOVER_TEXT.title)],
    });
  }

  #sourceSections(): HTMLElement {
    return createElement(this.#document, 'div', {
      className: CONTEXT_POPOVER_CLASS.sections,
      children: [
        this.#leftSection(),
        this.#rightSection(),
        contextText(this.#document, CONTEXT_POPOVER_CLASS.copy, CONTEXT_POPOVER_TEXT.description),
      ],
    });
  }

  #leftSection(): HTMLElement {
    const left = contextSection(this.#document, CONTEXT_POPOVER_CLASS.section, CONTEXT_POPOVER_TEXT.leftSection);
    const current = this.#options.currentPage;
    const title = current?.title ?? '';
    left.append(
      this.#createSource(
        current?.kind === 'block'
          ? `${CONTEXT_POPOVER_TEXT.zoomedBlock} · ${title}`
          : title || CONTEXT_POPOVER_TEXT.noPageOpen,
      ),
      this.#createPreferenceToggle('leftMetadata', {
        label: CONTEXT_POPOVER_TEXT.addMetadata,
        detail: CONTEXT_POPOVER_TEXT.metadataHint,
      }),
      this.#createPreferenceToggle('leftText', {
        label: CONTEXT_POPOVER_TEXT.fullPageText,
        detail: CONTEXT_POPOVER_TEXT.textHint,
      }),
    );
    return left;
  }

  #rightSection(): HTMLElement {
    const right = contextSection(
      this.#document,
      classNames(CONTEXT_POPOVER_CLASS.section, { [CONTEXT_POPOVER_CLASS.rightSection]: true }),
      CONTEXT_POPOVER_TEXT.rightSection,
    );
    right.append(
      this.#createSource(this.#rightPageSummary()),
      this.#createPreferenceToggle('rightMetadata', {
        label: CONTEXT_POPOVER_TEXT.rightMetadata,
        detail: CONTEXT_POPOVER_TEXT.rightMetadataHint,
      }),
      this.#createPreferenceToggle('rightText', {
        label: CONTEXT_POPOVER_TEXT.rightText,
        detail: CONTEXT_POPOVER_TEXT.textHint,
      }),
      this.#createPreferenceToggle('rightCollapsed', {
        label: CONTEXT_POPOVER_TEXT.includeCollapsed,
        detail: CONTEXT_POPOVER_TEXT.includeCollapsedHint,
      }),
    );
    return right;
  }

  #createPreferenceToggle(key: keyof ContextPreferences, text: Pick<ToggleOptions, 'label' | 'detail'>): HTMLElement {
    return this.#createToggle({
      ...text,
      on: this.#preferences[key],
      onToggle: () => this.#updatePreferences({ ...this.#preferences, [key]: !this.#preferences[key] }),
    });
  }

  #updatePreferences(preferences: ContextPreferences): void {
    this.#preferences = preferences;
    this.#options.onChange(preferences);
    this.#render();
  }

  #rightPageSummary(): string {
    if (this.#rightPages === null) return CONTEXT_POPOVER_TEXT.checkingRightSidebar;
    if (this.#rightPages.length === 0) return CONTEXT_POPOVER_TEXT.noRightSidebarPages;

    return this.#rightPages
      .map((page) => `${page.title}${page.collapsed ? CONTEXT_POPOVER_TEXT.collapsedSuffix : ''}`)
      .join(CONTEXT_POPOVER_TEXT.sourceSeparator);
  }

  #position(): void {
    if (!this.root.isConnected) return;

    const hostBounds = this.#host.getBoundingClientRect();
    const anchorBounds = this.#anchor.getBoundingClientRect();
    const { top, left } = anchoredOverlayPosition({
      hostBounds,
      anchorBounds,
      overlaySize: { width: this.root.offsetWidth, height: this.root.offsetHeight },
    });
    this.root.style.top = `${top}px`;
    this.root.style.left = `${left}px`;
  }

  #loadRightSidebarPages(): void {
    void this.#options
      .rightSidebarPages()
      .then((pages) => {
        if (this.#closed) return;

        this.#rightPages = pages;
        this.#render();
      })
      .catch(() => {
        // Logseq's sidebar is optional; its unavailable state remains the existing empty-source fallback.
        if (this.#closed) return;

        this.#rightPages = [];
        this.#render();
      });
  }
}

/** Opens a purpose-built source picker rather than a generic action menu. */
export function openContextPopover(options: ContextPopoverOptions): () => void {
  const popover = new ContextPopover(options);
  popover.mount();
  return () => popover.close();
}

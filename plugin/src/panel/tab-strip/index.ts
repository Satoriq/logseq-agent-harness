import { icon } from '../../shared/icon-library/index.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { classNames } from '../../shared/dom/class-names.ts';
import { Component } from '../../shared/dom/component.ts';
import { createElement, DOM_ATTRIBUTE, setAttributes, updateElement } from '../../shared/dom/element.ts';
import { listen } from '../../shared/dom/events.ts';
import { isActivationKey, rovingTargetIndex } from '../../shared/dom/keyboard.ts';
import type { Group, Tab } from '../../workspace/tab-layout/index.ts';
import {
  SCROLL_BUTTON_WIDTH_PX,
  TAB_STRIP_CLASS,
  TAB_STRIP_ICON_SIZE,
  TAB_STRIP_TEXT,
  tabElementId,
  tabPanelId,
} from './tab-strip-constants.ts';
import { edgeStatus, type TabPresentation } from './presentation.ts';
import type { ChatStatus } from '../../chat/chat-view/chat-status.ts';

const LINE_HEIGHT = 16;
const SCROLL_FRACTION = 0.75;

export { linkTabPanel } from './aria.ts';
export { describeTab } from './presentation.ts';
export { TAB_STRIP_CLASS, TAB_STRIP_TEXT } from './tab-strip-constants.ts';

export type TabStripItem = { tab: Tab; presentation: TabPresentation };

type TabBinding = {
  options: TabStripOptions;
  tabElement: HTMLElement;
  label: HTMLElement;
  item: TabStripItem;
  index: number;
};

type TabKeydown = { event: KeyboardEvent; options: TabStripOptions; tab: Tab; index: number };

export type TabStripOptions = {
  doc: Document;
  group: Group;
  tabs: readonly TabStripItem[];
  onActivate: (tabId: string, focusComposer: boolean) => void;
  onClose: (tabId: string) => void;
  onCreate: (groupId: string) => void;
  onShowTitle: (tab: HTMLElement, label: HTMLElement, title: string) => void;
  onHideTitle: () => void;
  onPress: (event: PointerEvent, tab: Tab, signal: AbortSignal) => void;
};

function createStatusDot(doc: Document, className: string, status: ChatStatus): HTMLElement {
  return createElement(doc, 'span', { className, dataset: { status } });
}

/** The focused tab row for one workspace group. Its listeners die with the row on rebuild. */
export class TabStrip extends Component {
  readonly #row: HTMLElement;
  readonly #statuses: { dot: HTMLElement; status: ChatStatus }[] = [];

  constructor(options: TabStripOptions) {
    super(createElement(options.doc, 'div', { className: TAB_STRIP_CLASS.root }));
    const row = createElement(options.doc, 'div', {
      className: TAB_STRIP_CLASS.tabList,
      attributes: { [DOM_ATTRIBUTE.role]: 'tablist' },
    });
    this.#row = row;
    const left = this.#scrollButton(options, 'left');
    const right = this.#scrollButton(options, 'right');
    this.root.append(left, row, right);
    row.append(
      ...options.tabs.map((item, index) => this.#createTab(options, item, index)),
      this.#newTabButton(options),
    );
    const index = options.tabs.findIndex(({ presentation }) => presentation.isActive);

    const updateEdges = () => {
      const { scrollLeft, scrollWidth, clientWidth } = row;
      const hasMoreLeft = scrollLeft > 1;
      const hasMoreRight = scrollWidth - clientWidth - scrollLeft > 1;
      row.toggleAttribute('data-more-left', hasMoreLeft);
      row.toggleAttribute('data-more-right', hasMoreRight);
      this.#showEdgeStatus(left, 'left', hasMoreLeft);
      this.#showEdgeStatus(right, 'right', hasMoreRight);
    };

    row.addEventListener('scroll', updateEdges, { passive: true, signal: this.signal });
    row.addEventListener(
      'wheel',
      (event) => {
        if (event.ctrlKey || event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;

        const before = row.scrollLeft;
        const pixelUnit = event.deltaMode === 1 ? LINE_HEIGHT : 1;
        const unit = event.deltaMode === 2 ? row.clientWidth : pixelUnit;
        row.scrollLeft += event.deltaY * unit;
        if (row.scrollLeft !== before) event.preventDefault();
      },
      { passive: false, signal: this.signal },
    );
    const observer = new ResizeObserver(() => {
      if (index >= 0) this.#centerActive(index, options.tabs.length);

      updateEdges();
    });
    observer.observe(row);
    this.signal.addEventListener('abort', () => observer.disconnect());
  }

  /** A dot in the corner of an arrow, for the tabs whose own dot is scrolled away there. */
  #showEdgeStatus(button: HTMLElement, side: 'left' | 'right', hasMore: boolean): void {
    const row = this.#row.getBoundingClientRect();

    const isHidden = ({ dot }: { dot: HTMLElement }): boolean => {
      const { left, right } = dot.getBoundingClientRect();
      return side === 'left' ? left < row.left + SCROLL_BUTTON_WIDTH_PX : right > row.right - SCROLL_BUTTON_WIDTH_PX;
    };

    const status = hasMore ? edgeStatus(this.#statuses.filter(isHidden).map((item) => item.status)) : null;
    const dot = button.querySelector<HTMLElement>('[data-status]');
    if (status === (dot?.dataset.status ?? null)) return;

    dot?.remove();
    const label = status ? TAB_STRIP_TEXT.withStatus(TAB_STRIP_TEXT[side], status) : TAB_STRIP_TEXT[side];
    updateElement(button, { title: label });
    setAttributes(button, { [DOM_ATTRIBUTE.ariaLabel]: label });
    if (status) button.append(createStatusDot(button.ownerDocument, TAB_STRIP_CLASS.edgeStatus, status));
  }

  #scrollButton(options: TabStripOptions, direction: 'left' | 'right'): HTMLButtonElement {
    return createButton(options.doc, {
      className: TAB_STRIP_CLASS.scroll,
      icon: icon(options.doc, 'chevron', TAB_STRIP_ICON_SIZE.scroll),
      title: TAB_STRIP_TEXT[direction],
      signal: this.signal,
      onClick: () => {
        options.onHideTitle();
        const distance = this.#row.clientWidth * SCROLL_FRACTION;
        this.#row.scrollBy({ left: direction === 'left' ? -distance : distance });
      },
    });
  }

  /** Center the active tab, adjusting for unequal title widths so its neighbors fit. */
  #centerActive(index: number, count: number): void {
    const row = this.#row;
    if (!row.clientWidth || row.scrollWidth <= row.clientWidth) return;

    const bounds = row.getBoundingClientRect();
    const tabs = [...row.children].map((child) => child.getBoundingClientRect());
    const active = tabs[index];
    if (!active) return;

    const center = (active.left + active.right - bounds.left - bounds.right) / 2;
    let shift = center;

    // Prefer two whole tabs on either side, then one. The browser clamps at either end.
    for (const radius of [2, 1]) {
      const left = (tabs[Math.max(0, index - radius)] ?? active).left - bounds.left;
      const right = (tabs[Math.min(count - 1, index + radius)] ?? active).right - bounds.right;
      if (right > left) continue;

      shift = Math.max(right, Math.min(left, center));
      break;
    }

    row.scrollLeft += shift;
  }

  #createTab(options: TabStripOptions, item: TabStripItem, index: number): HTMLElement {
    const { tab, presentation } = item;
    const label = createElement(options.doc, 'span', { className: TAB_STRIP_CLASS.label, text: presentation.title });
    const { status } = presentation;
    const dot = status && createStatusDot(options.doc, TAB_STRIP_CLASS.status, status);
    if (dot) this.#statuses.push({ dot, status });

    const tabElement = createElement(options.doc, 'div', {
      id: tabElementId(tab.id),
      className: classNames(TAB_STRIP_CLASS.tab, {
        [TAB_STRIP_CLASS.active]: presentation.isActive,
        [TAB_STRIP_CLASS.focused]: presentation.isFocused,
      }),
      tabIndex: presentation.isActive ? 0 : -1,
      dataset: { tab: tab.id },
      attributes: {
        [DOM_ATTRIBUTE.role]: 'tab',
        [DOM_ATTRIBUTE.ariaLabel]: presentation.accessibleTitle,
        [DOM_ATTRIBUTE.ariaSelected]: String(presentation.isActive),
        [DOM_ATTRIBUTE.ariaControls]: tabPanelId(tab.id),
      },
      children: [dot, label],
    });
    this.#bindTabEvents({ options, tabElement, label, item, index });
    return createElement(options.doc, 'div', {
      className: TAB_STRIP_CLASS.tabItem,
      children: [tabElement, this.#closeButton(options, tab.id)],
    });
  }

  #closeButton(options: TabStripOptions, tabId: string): HTMLButtonElement {
    return createButton(options.doc, {
      className: TAB_STRIP_CLASS.closeButton,
      icon: icon(options.doc, 'close', TAB_STRIP_ICON_SIZE.close),
      title: TAB_STRIP_TEXT.closeTab,
      onClick: () => options.onClose(tabId),
      signal: this.signal,
    });
  }

  #bindTabEvents(binding: TabBinding): void {
    const { options, tabElement, label, item, index } = binding;
    const { tab, presentation } = item;
    const showTitle = (): void => options.onShowTitle(tabElement, label, presentation.accessibleTitle);
    listen({ target: tabElement, type: 'pointerenter', listener: showTitle, signal: this.signal });
    listen({ target: tabElement, type: 'pointerleave', listener: options.onHideTitle, signal: this.signal });
    listen({ target: tabElement, type: 'focusin', listener: showTitle, signal: this.signal });
    listen({
      target: tabElement,
      type: 'focusout',
      listener: (event) => {
        if (!tabElement.contains((event as FocusEvent).relatedTarget as Node | null)) options.onHideTitle();
      },
      signal: this.signal,
    });
    tabElement.addEventListener('pointerdown', (event) => options.onPress(event, tab, this.signal), {
      signal: this.signal,
    });
    tabElement.addEventListener('keydown', (event) => this.#handleKeydown({ event, options, tab, index }), {
      signal: this.signal,
    });
  }

  #handleKeydown(input: TabKeydown): void {
    const { event, options, tab, index } = input;
    if (event.target !== event.currentTarget) return;

    if (isActivationKey(event)) {
      event.preventDefault();
      options.onActivate(tab.id, false);
      return;
    }

    const targetIndex = rovingTargetIndex(event.key, { currentIndex: index, count: options.tabs.length });
    const target = targetIndex === null ? undefined : options.tabs[targetIndex];
    if (!target) return;

    event.preventDefault();
    options.onActivate(target.tab.id, false);
  }

  #newTabButton(options: TabStripOptions): HTMLButtonElement {
    return createButton(options.doc, {
      className: TAB_STRIP_CLASS.newTabButton,
      icon: icon(options.doc, 'plus', TAB_STRIP_ICON_SIZE.newTab),
      title: TAB_STRIP_TEXT.newTab,
      onClick: () => options.onCreate(options.group.id),
      signal: this.signal,
    });
  }
}

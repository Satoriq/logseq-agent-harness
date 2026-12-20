import { applyActivityDefault } from '../../chat/chat-view/activity-disclosure.ts';
import { Component } from '../../shared/dom/component.ts';
import { createElement, DOM_ATTRIBUTE, setAttributes } from '../../shared/dom/element.ts';
import { PANEL_MOUNT_ID, PANEL_MOUNT_ROLE, PANEL_MOUNT_TEXT } from '../panel-mount/panel-mount-constants.ts';
import {
  fitPopoutBounds,
  formatPopoutBounds,
  parsePopoutBounds,
  popoutFeatures,
  screenWorkArea,
  windowBounds,
} from './popout-bounds.ts';
import {
  POPOUT_CLASS,
  POPOUT_SAVE_DELAY_MS,
  POPOUT_TEXT,
  POPOUT_THEME,
  POPOUT_WINDOW,
} from './popout-mount-constants.ts';
import type { PopoutMountOptions } from './types.ts';

export type { PopoutMountOptions } from './types.ts';

function createPopoutRoot(doc: Document): HTMLDivElement {
  return createElement(doc, 'div', {
    id: PANEL_MOUNT_ID,
    className: POPOUT_CLASS.panel,
    attributes: {
      [DOM_ATTRIBUTE.role]: PANEL_MOUNT_ROLE.landmark,
      [DOM_ATTRIBUTE.ariaLabel]: PANEL_MOUNT_TEXT.landmark,
    },
  });
}

/** Logseq's light or dark theme, its macOS class and the colours the panel's CSS borrows. */
function copyTheme(from: Document, to: Document): void {
  const source = from.documentElement;
  const target = to.documentElement;
  setAttributes(target, { [POPOUT_THEME.themeAttribute]: source.getAttribute(POPOUT_THEME.themeAttribute) });
  target.classList.toggle(POPOUT_THEME.macClass, source.classList.contains(POPOUT_THEME.macClass));
  const computed = from.defaultView?.getComputedStyle(source);

  for (const name of POPOUT_THEME.variables) {
    const value = computed?.getPropertyValue(name).trim();
    if (value) target.style.setProperty(name, value);
  }
}

function prepareDocument(doc: Document, options: Pick<PopoutMountOptions, 'opener' | 'style'>): void {
  doc.documentElement.classList.add(POPOUT_CLASS.window);
  copyTheme(options.opener.document, doc);
  doc.head.append(
    createElement(doc, 'title', { text: POPOUT_TEXT.title }),
    createElement(doc, 'style', { text: options.style }),
  );
}

/**
 * The panel in its own Logseq window, which stays above other apps. The window belongs to Logseq:
 * it has Logseq's title bar and closes when Logseq reloads or quits.
 */
export class PopoutMount extends Component {
  /** Floating inside Logseq's page has no meaning here. */
  readonly floating = null;
  readonly #view: Window;
  readonly #options: PopoutMountOptions;
  #saveTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(view: Window, options: PopoutMountOptions) {
    super(createPopoutRoot(view.document));
    this.#view = view;
    this.#options = options;
  }

  mount(): void {
    prepareDocument(this.#view.document, this.#options);
    this.#view.document.body.append(this.root);
    this.updateActivityDefault();
    this.#bindWindow();
    this.#followTheme();
  }

  /** The settings for folding tool steps changed. */
  updateActivityDefault(): void {
    applyActivityDefault(this.root, true, this.#options.activityDefaults());
  }

  focus(): void {
    this.#view.focus();
  }

  /** Closes the window from the plugin's side, so `onClosed` does not run. */
  override destroy(): void {
    clearTimeout(this.#saveTimer);
    this.#saveBounds();
    super.destroy();
    this.#view.close();
  }

  #bindWindow(): void {
    const { signal } = this;
    this.#view.addEventListener('resize', () => this.#scheduleSave(), { signal });
    this.#view.addEventListener('pagehide', () => this.#closedByUser(), { signal });
  }

  /** Moving the window fires no event, so its place is read once more as it closes. */
  #closedByUser(): void {
    this.#saveBounds();
    this.#options.onClosed();
  }

  /** Theme and accent changes in Logseq reach the pop-out while it is open. */
  #followTheme(): void {
    const from = this.#options.opener.document;
    const observer = new MutationObserver(() => copyTheme(from, this.#view.document));
    observer.observe(from.documentElement, {
      attributes: true,
      attributeFilter: [...POPOUT_THEME.watchedAttributes],
    });
    this.signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  }

  #scheduleSave(): void {
    clearTimeout(this.#saveTimer);
    this.#saveTimer = setTimeout(() => this.#saveBounds(), POPOUT_SAVE_DELAY_MS);
  }

  /** A closed window reads as zero size: keep the last bounds instead. */
  #saveBounds(): void {
    if (this.#view.closed || this.#view.outerWidth === 0) return;

    this.#options.saveBounds(formatPopoutBounds(windowBounds(this.#view)));
  }
}

/** Opens the window at its saved place. Null when Logseq or Electron refused it. */
export function openPopoutMount(options: PopoutMountOptions): PopoutMount | null {
  const { opener } = options;
  const bounds = fitPopoutBounds(screenWorkArea(opener.screen), parsePopoutBounds(options.savedBounds));
  const view = opener.open(POPOUT_WINDOW.url, POPOUT_WINDOW.name, popoutFeatures(bounds));
  if (!view) return null;

  const mount = new PopoutMount(view, options);
  mount.mount();
  return mount;
}

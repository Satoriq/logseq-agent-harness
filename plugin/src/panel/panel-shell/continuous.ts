import type { ContinueStatus } from '../../../../core/src/contracts/chat-records.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, DOM_ATTRIBUTE, setAttributes } from '../../shared/dom/element.ts';
import { PANEL_ROOT_ID } from '../../shared/dom/panel-root-constants.ts';
import { icon } from '../../shared/icon-library/index.ts';
import { openMenu } from '../../shared/popup-menu/index.ts';
import type { MenuHandle } from '../../shared/popup-menu/types.ts';
import {
  CONTINUOUS_CLASS,
  CONTINUOUS_GROUPS,
  CONTINUOUS_LIST_HEIGHT,
  CONTINUOUS_REFRESH_MS,
  CONTINUOUS_TEXT,
  SAMPLE_GRAPH,
} from './continuous-constants.ts';
import { continuousSections } from './continuous-list.ts';
import { DEMO_CHATS } from './demo-activity-constants.ts';
import type { PanelDeps } from './types.ts';

type ContinuousDependencies = Pick<PanelDeps, 'doc' | 'orchestrator' | 'showsGraph'>;

/** The top bar's cycle: counts the chats in Continue mode by state, and opens their list. */
class ContinuousButton {
  readonly root: HTMLButtonElement;
  readonly #dependencies: ContinuousDependencies;
  readonly #openChat: (id: string) => void;
  #live: ContinueStatus[] = [];
  #shown: ContinueStatus[] = [];
  #isReading = false;
  /** Draws the list again, while it is open. */
  #repaint: (() => void) | undefined;

  constructor(dependencies: ContinuousDependencies, signal: AbortSignal, openChat: (id: string) => void) {
    const { doc } = dependencies;
    this.#dependencies = dependencies;
    this.#openChat = openChat;
    this.root = createButton(doc, {
      ...{ className: CONTINUOUS_CLASS.button, title: CONTINUOUS_TEXT.title, signal },
      onClick: () => {
        openMenu(this.root, [{ kind: 'section', create: (menu) => this.#list(menu) }]);
        void this.#refresh(signal);
      },
    });
    this.#count();
    this.#watch(signal);
  }

  /** Keep checking a visible toolbar even when the button has no activity to show. */
  #watch(signal: AbortSignal): void {
    const timer = setInterval(() => {
      if (this.root.parentElement?.getClientRects().length) void this.#refresh(signal);
    }, CONTINUOUS_REFRESH_MS);
    signal.addEventListener('abort', () => clearInterval(timer), { once: true });
    void this.#refresh(signal);
  }

  #list(menu: MenuHandle): HTMLElement {
    const { doc } = this.#dependencies;
    const list = createElement(doc, 'div', { className: CONTINUOUS_CLASS.list });

    const render = (): void => {
      const { panelShare, unknownPanelPx } = CONTINUOUS_LIST_HEIGHT;
      const panelHeight = this.root.closest(`#${PANEL_ROOT_ID}`)?.clientHeight ?? unknownPanelPx;
      list.style.maxHeight = `${Math.floor(panelHeight * panelShare)}px`;
      list.replaceChildren(...continuousSections({ doc, menu }, this.#shown, this.#openChat));
      menu.layout();
    };

    this.#repaint = render;
    menu.signal.addEventListener('abort', () => (this.#repaint = undefined), { once: true });
    render();
    return list;
  }

  async #refresh(signal: AbortSignal): Promise<void> {
    if (this.#isReading || signal.aborted) return;

    this.#isReading = true;
    const chats = await this.#read();
    this.#isReading = false;
    if (signal.aborted || JSON.stringify(this.#shown) === JSON.stringify(chats)) return;

    this.#shown = chats;
    this.#count();
    this.#repaint?.();
  }

  /** The Orchestrator may be off or older than this button. The last list then stays. */
  async #read(): Promise<ContinueStatus[]> {
    const { orchestrator, showsGraph } = this.#dependencies;
    const [live, hasSamples] = await Promise.all([
      orchestrator?.continuous?.().catch(() => null),
      showsGraph?.(SAMPLE_GRAPH).catch(() => false),
    ]);
    if (live) this.#live = live;

    return hasSamples ? [...this.#live, ...DEMO_CHATS] : this.#live;
  }

  #count(): void {
    const { doc } = this.#dependencies;
    const groups = CONTINUOUS_GROUPS.map(({ state, name }) => {
      const count = this.#shown.filter((chat) => chat.state === state).length;
      return { state, name, count };
    });
    this.root.replaceChildren(
      icon(doc, 'cycle'),
      ...groups.map(({ state, count }) =>
        createElement(doc, 'span', { dataset: { state, ...(count > 0 && { active: 'true' }) }, text: String(count) }),
      ),
    );

    const isLimited = this.#shown.some((chat) => chat.limited);
    const counts = groups.map(({ name, count }) => CONTINUOUS_TEXT.counter(name, count));
    this.root.title = [...(isLimited ? [CONTINUOUS_TEXT.limited] : []), CONTINUOUS_TEXT.title, ...counts].join(' · ');
    setAttributes(this.root, { [DOM_ATTRIBUTE.ariaLabel]: this.root.title });
  }
}

export function continuousButton(
  dependencies: ContinuousDependencies,
  signal: AbortSignal,
  openChat: (id: string) => void,
): HTMLButtonElement {
  return new ContinuousButton(dependencies, signal, openChat).root;
}

import type { McpServerStatus } from '../../../../core/src/contracts/mcp-servers.ts';
import { errorMessage } from '../../../../core/src/shared/errors.ts';
import { createElement, setChildren } from '../../shared/dom/element.ts';
import {
  menuActionRow,
  menuCheckRow,
  menuHint,
  menuList,
  updateCheckRow,
} from '../../shared/popup-menu/menu-section.ts';
import { POPUP_MENU_CLASS } from '../../shared/popup-menu/popup-menu-constants.ts';
import type { MenuHandle } from '../../shared/popup-menu/index.ts';
import { MCP_MENU_TEXT } from './mcp-picker-constants.ts';
import type { McpServersPort } from './types.ts';

export type McpMenuOptions = {
  doc: Document;
  port: McpServersPort;
  menu: MenuHandle;
  isBrowserLocal: boolean;
  /** The last list, shown at once while the Orchestrator is asked again. */
  known: readonly McpServerStatus[] | undefined;
  onRead: (servers: readonly McpServerStatus[] | undefined) => void;
  onAdd: () => void;
  onSignIn: (server: McpServerStatus) => void;
};

type ActionWords = { name: 'plus' | 'settings'; label: string; title: string };

/** "4 tools · example.com". The address tells two servers with friendly names apart. */
export function serverRowDetail({ needsSignIn, tools, url }: McpServerStatus): string {
  const { host } = new URL(url);
  if (needsSignIn) return `${MCP_MENU_TEXT.signInAgain} · ${host}`;

  return tools ? `${MCP_MENU_TEXT.tools(tools.length)} · ${host}` : host;
}

/** The MCP servers in the + menu: a checked one is connected. */
export class McpMenu {
  readonly root: HTMLElement;
  readonly #options: McpMenuOptions;
  readonly #list: HTMLElement;
  /** What went wrong with the last click. */
  readonly #problem: HTMLElement;

  constructor(options: McpMenuOptions) {
    const { doc, known, isBrowserLocal } = options;
    this.#options = options;
    this.#list = menuList(doc, MCP_MENU_TEXT.heading);
    this.#problem = menuHint(doc, '');
    this.root = createElement(doc, 'div', {
      className: POPUP_MENU_CLASS.section,
      children: [
        isBrowserLocal && menuHint(doc, MCP_MENU_TEXT.browserLocal),
        this.#list,
        createElement(doc, 'div', {
          className: POPUP_MENU_CLASS.actions,
          children: [
            this.#action({ name: 'plus', label: MCP_MENU_TEXT.add, title: MCP_MENU_TEXT.addTitle }, options.onAdd),
            this.#action(
              { name: 'settings', label: MCP_MENU_TEXT.manage, title: MCP_MENU_TEXT.manageTitle },
              options.port.openSettings,
            ),
          ],
        }),
        this.#problem,
      ],
    });
    if (known) this.#show(known);
    else setChildren(this.#list, [menuHint(doc, MCP_MENU_TEXT.loading)]);

    const ready = this.#read();
    if (known === undefined) options.menu.waitFor(ready);
  }

  #action(row: ActionWords, run: () => void): HTMLElement {
    const { menu } = this.#options;
    return menuActionRow(this.#options, {
      ...row,
      onClick: () => {
        menu.close();
        run();
      },
    });
  }

  async #read(): Promise<void> {
    const { port, menu, known, onRead } = this.#options;

    try {
      const servers = await port.list();
      onRead(servers);
      // The same list again must not take the focus from a row.
      if (!menu.signal.aborted && JSON.stringify(servers) !== JSON.stringify(known)) this.#show(servers);
    } catch (error) {
      onRead(undefined);
      if (!menu.signal.aborted) this.#show([], errorMessage(error, MCP_MENU_TEXT.failed));
    }
  }

  #show(servers: readonly McpServerStatus[], problem = ''): void {
    const { doc, menu } = this.#options;
    const isEmpty = servers.length === 0 && problem === '';
    setChildren(this.#list, isEmpty ? [menuHint(doc, MCP_MENU_TEXT.none)] : servers.map((server) => this.#row(server)));
    this.#problem.textContent = problem;
    menu.layout();
  }

  #row(server: McpServerStatus): HTMLButtonElement {
    const { menu, onSignIn } = this.#options;
    const { name, enabled } = server;
    const needsSignIn = enabled && server.needsSignIn === true;
    const switchTitle = enabled ? MCP_MENU_TEXT.disconnect(name) : MCP_MENU_TEXT.connect(name);
    const row = menuCheckRow(this.#options, {
      ...{ name, detail: serverRowDetail(server), isChecked: enabled },
      title: needsSignIn ? MCP_MENU_TEXT.signInAgainTitle(name) : switchTitle,
      onClick: () => {
        if (!needsSignIn) {
          void this.#toggle(server, row);
          return;
        }

        menu.close();
        onSignIn(server);
      },
    });
    return row;
  }

  /** The tick follows the Orchestrator's answer, so it never says "connected" for a server that is not. */
  async #toggle({ id, enabled }: McpServerStatus, row: HTMLButtonElement): Promise<void> {
    const { port, menu, onRead } = this.#options;
    const state = { title: row.title, isChecked: enabled };
    updateCheckRow(row, { ...state, isDisabled: true });

    try {
      const { servers } = await port.change(id, enabled ? 'disable' : 'enable');
      onRead(servers);
      if (menu.signal.aborted) return;

      this.#show(servers);
      const index = servers.findIndex((server) => server.id === id);
      this.#list.querySelectorAll('button')[index]?.focus({ preventScroll: true });
    } catch (error) {
      if (menu.signal.aborted) return;

      updateCheckRow(row, state);
      this.#problem.textContent = errorMessage(error, MCP_MENU_TEXT.failed);
      menu.layout();
    }
  }
}

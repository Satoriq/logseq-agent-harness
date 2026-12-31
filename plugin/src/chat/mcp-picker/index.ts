import type { McpServerStatus } from '../../../../core/src/contracts/mcp-servers.ts';
import { PANEL_ROOT_SELECTOR } from '../../shared/dom/panel-root-constants.ts';
import { menuFold } from '../../shared/popup-menu/menu-fold.ts';
import type { MenuHandle, MenuRow } from '../../shared/popup-menu/index.ts';
import { McpMenu } from './mcp-menu.ts';
import { MCP_MENU_TEXT } from './mcp-picker-constants.ts';
import { openMcpServerDialog } from './mcp-server-dialog.ts';
import type { McpServersPort } from './types.ts';

export type { McpServersPort } from './types.ts';

export type McpPickerOptions = {
  doc: Document;
  /** Absent hides the servers. */
  port: McpServersPort | undefined;
  isBrowserLocal: boolean;
};

/** The MCP servers' part of the + menu, and the windows it opens. A server is connected for every Orchestrator chat. */
export class McpPicker {
  readonly #options: McpPickerOptions;
  #known: readonly McpServerStatus[] | undefined;
  #isOpen = false;
  #isReading = false;

  constructor(options: McpPickerOptions) {
    this.#options = options;
  }

  /** Reads the list before the menu opens, so that it is drawn at its full height. */
  async preload(): Promise<void> {
    if (this.#known !== undefined || this.#isReading) return;

    this.#isReading = true;
    const known = await this.#options.port?.list().catch(() => undefined);
    this.#isReading = false;
    // The menu can have read a newer list meanwhile.
    this.#known ??= known;
  }

  /** `anchor` opens the menu, and opens it again after a server was added. */
  menuRows(anchor: HTMLElement): MenuRow[] {
    const { port } = this.#options;
    return port ? [{ kind: 'section', create: (menu) => this.#fold(menu, port, anchor) }] : [];
  }

  #fold(menu: MenuHandle, port: McpServersPort, anchor: HTMLElement): HTMLElement {
    const { doc, isBrowserLocal } = this.#options;
    return menuFold({
      ...{ doc, menu, label: MCP_MENU_TEXT.heading, title: MCP_MENU_TEXT.title, isOpen: this.#isOpen },
      note: () => MCP_MENU_TEXT.note(this.#known?.filter(({ enabled }) => enabled).length ?? 0),
      onToggle: (isOpen) => (this.#isOpen = isOpen),
      create: (refresh) =>
        new McpMenu({
          ...{ doc, port, menu, isBrowserLocal, known: this.#known },
          onRead: (servers) => {
            this.#known = servers;
            refresh();
          },
          onAdd: () => this.#openDialog(port, anchor),
          onSignIn: (server) => this.#openDialog(port, anchor, server),
        }).root,
    });
  }

  #openDialog(port: McpServersPort, anchor: HTMLElement, server?: McpServerStatus): void {
    const host = anchor.closest<HTMLElement>(PANEL_ROOT_SELECTOR);
    if (!host) return;

    openMcpServerDialog({
      ...{ doc: this.#options.doc, host, port },
      ...(server ? { server } : {}),
      onConnected: () => anchor.click(),
    });
  }
}

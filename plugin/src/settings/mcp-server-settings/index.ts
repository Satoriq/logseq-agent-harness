import type { McpServerAction, McpServerStatus } from '../../../../core/src/contracts/mcp-servers.ts';
import { errorMessage } from '../../../../core/src/shared/errors.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { classNames } from '../../shared/dom/class-names.ts';
import { Component } from '../../shared/dom/component.ts';
import { createElement, DOM_ATTRIBUTE, setChildren, updateElement } from '../../shared/dom/element.ts';
import { STATE_CLASS } from '../../shared/dom/state-classes.ts';
import type { StatusTone } from '../../shared/dom/status-line.ts';
import { MCP_SERVERS_KEY } from '../plugin-settings-schema/index.ts';
import { alwaysShown, watchSettingsSection } from '../settings-section/index.ts';
import { MCP_SERVER_CLASS, MCP_SERVER_TEXT } from './mcp-server-settings-constants.ts';
import { serverDetail, serverListFailure } from './mcp-server-view.ts';

export type McpServerSettingsOptions = {
  /** Null when no Orchestrator is configured. */
  list: (() => Promise<McpServerStatus[]>) | null;
  change: (id: string, action: McpServerAction) => Promise<McpServerStatus[]>;
};

/** A change sent to the Orchestrator, and what to say about it. */
type ServerChange = {
  send: () => Promise<McpServerStatus[]>;
  pending?: string;
  done: string;
};

/** The connected MCP servers on Logseq's settings page. They are added from the + menu of a chat. */
export class McpServerCard extends Component {
  readonly #doc: Document;
  readonly #options: McpServerSettingsOptions;
  readonly #rows: HTMLDivElement;
  readonly #status: HTMLDivElement;
  /** The rows are rebuilt after every change; their listeners go with them. */
  #rowsLifecycle = new AbortController();
  #isBusy = false;

  constructor(doc: Document, options: McpServerSettingsOptions) {
    const rows = createElement(doc, 'div', { className: MCP_SERVER_CLASS.rows });
    const status = createElement(doc, 'div', {
      className: MCP_SERVER_CLASS.status,
      attributes: { [DOM_ATTRIBUTE.role]: 'status', [DOM_ATTRIBUTE.ariaLive]: 'polite' },
    });
    super(createElement(doc, 'section', { className: MCP_SERVER_CLASS.card, children: [rows, status] }));
    this.#doc = doc;
    this.#options = options;
    this.#rows = rows;
    this.#status = status;

    this.#loadServers();
  }

  override destroy(): void {
    this.#rowsLifecycle.abort();
    super.destroy();
  }

  #loadServers(): void {
    const { list } = this.#options;

    if (!list) {
      this.#setStatus(MCP_SERVER_TEXT.noOrchestrator, 'bad');
      return;
    }

    this.#setStatus(MCP_SERVER_TEXT.loading);
    list().then(
      (servers) => {
        this.#renderRows(servers);
        this.#setStatus(servers.length === 0 ? MCP_SERVER_TEXT.none : '');
      },
      (error: unknown) => this.#setStatus(serverListFailure(error), 'bad'),
    );
  }

  #setStatus(text: string, tone: StatusTone = 'neutral'): void {
    if (this.signal.aborted) return;

    updateElement(this.#status, {
      text,
      className: classNames(MCP_SERVER_CLASS.status, { [STATE_CLASS.bad]: tone === 'bad' }),
    });
  }

  #renderRows(servers: readonly McpServerStatus[]): void {
    if (this.signal.aborted) return;

    this.#rowsLifecycle.abort();
    this.#rowsLifecycle = new AbortController();
    const { signal } = this.#rowsLifecycle;
    setChildren(
      this.#rows,
      servers.map((server) => this.#createRow(server, signal)),
    );
  }

  #createRow(server: McpServerStatus, signal: AbortSignal): HTMLDivElement {
    const about = createElement(this.#doc, 'div', {
      className: MCP_SERVER_CLASS.about,
      children: [
        createElement(this.#doc, 'span', { className: MCP_SERVER_CLASS.name, text: server.name }),
        createElement(this.#doc, 'span', {
          className: MCP_SERVER_CLASS.detail,
          text: serverDetail(server),
          title: server.tools?.join(', ') ?? '',
        }),
      ],
    });
    const controls = createElement(this.#doc, 'div', {
      className: MCP_SERVER_CLASS.controls,
      children: this.#createRowButtons(server, signal),
    });
    return createElement(this.#doc, 'div', { className: MCP_SERVER_CLASS.row, children: [about, controls] });
  }

  #createRowButtons({ id, name, enabled }: McpServerStatus, signal: AbortSignal): HTMLButtonElement[] {
    const button = (label: string, title: string, change: ServerChange): HTMLButtonElement =>
      createButton(this.#doc, {
        ...{ className: MCP_SERVER_CLASS.button, label, title, signal },
        onClick: () => this.#submitChange(change),
      });
    const send = (action: McpServerAction) => async () => this.#options.change(id, action);
    const text = MCP_SERVER_TEXT;
    const check = button(text.check, text.checkTitle(name), {
      send: send('check'),
      pending: text.connecting(name),
      done: text.checked(name),
    });
    return [
      ...(enabled ? [check] : []),
      enabled
        ? button(text.turnOff, '', { send: send('disable'), done: text.turnedOff(name) })
        : button(text.turnOn, '', { send: send('enable'), done: text.turnedOn(name) }),
      button(text.remove, text.removeTitle(name), { send: send('remove'), done: text.removed(name) }),
    ];
  }

  /** One change at a time: a second click while the Orchestrator is still answering is ignored. */
  #submitChange({ send, pending, done }: ServerChange): void {
    if (this.#isBusy) return;

    this.#isBusy = true;
    if (pending !== undefined) this.#setStatus(pending);

    send()
      .then((servers) => {
        this.#renderRows(servers);
        this.#setStatus(done);
      })
      .catch((error: unknown) => this.#setStatus(errorMessage(error, MCP_SERVER_TEXT.failed), 'bad'))
      .finally(() => {
        this.#isBusy = false;
      });
  }
}

/** Mounts the card right after the "MCP servers" heading whenever the settings page shows. */
export function watchMcpServerSettings(doc: Document, options: () => McpServerSettingsOptions): () => void {
  const section = watchSettingsSection({
    doc,
    headingKey: MCP_SERVERS_KEY,
    identity: alwaysShown,
    create: () => new McpServerCard(doc, options()),
  });
  return () => section.stop();
}

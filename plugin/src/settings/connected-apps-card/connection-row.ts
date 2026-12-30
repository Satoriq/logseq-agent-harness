import { CHATGPT_APP } from '../../../../core/src/contracts/connected-apps.ts';
import type {
  AppConnection,
  ConnectedAppAction,
  ConnectedAppId,
  ConnectedAppRequest,
  ConnectedAppsReply,
  TunnelStatus,
} from '../../../../core/src/contracts/connected-apps.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { copyText } from '../../shared/dom/clipboard.ts';
import { createElement, DOM_ATTRIBUTE, updateElement } from '../../shared/dom/element.ts';
import {
  APP_TEXT,
  CONNECTED_APPS_CLASS,
  CONNECTED_APPS_TEXT as TEXT,
  OPENAI_PAGE,
  TUNNEL_TEXT,
} from './connected-apps-card-constants.ts';
import { ConnectionLine } from './connection-line.ts';
import { connectionView, rowView } from './connection-view.ts';
import type { RowView } from './connection-view.ts';
import { TunnelForm } from './tunnel-form.ts';

type RowButtons = Record<'connect' | 'repair' | 'forgetKey' | 'openPlugins', HTMLButtonElement>;

export type ConnectionRowOptions = {
  id: ConnectedAppId;
  signal: AbortSignal;
  openLink: (url: string) => void;
  onAction: (request: ConnectedAppRequest) => void;
};

const PENDING_TEXT: Readonly<Record<ConnectedAppAction, string>> = {
  connect: TEXT.connecting,
  repair: TEXT.repairing,
  disconnect: TEXT.disconnecting,
  'forget-key': TEXT.forgetting,
};

/** One app: its graphs, and its buttons. Its nodes stay, so a status update keeps focus and typed text. */
export class ConnectionRow {
  readonly root: HTMLElement;
  readonly #doc: Document;
  readonly #options: ConnectionRowOptions;
  readonly #graphs: HTMLElement;
  readonly #lines = new Map<string, ConnectionLine>();
  readonly #state: HTMLElement;
  readonly #error: HTMLElement;
  readonly #form: TunnelForm | null;
  readonly #buttons: RowButtons;
  /** The graph that the Connect button names. */
  #graph: string | null = null;
  #tunnel: TunnelStatus | null = null;

  constructor(doc: Document, options: ConnectionRowOptions) {
    const { id, signal, openLink } = options;
    this.#doc = doc;
    this.#options = options;
    this.#graphs = createElement(doc, 'div', { className: CONNECTED_APPS_CLASS.graphs });
    this.#state = createElement(doc, 'div', {
      className: CONNECTED_APPS_CLASS.state,
      attributes: { [DOM_ATTRIBUTE.role]: 'status', [DOM_ATTRIBUTE.ariaLive]: 'polite' },
    });
    this.#error = createElement(doc, 'div', {
      className: CONNECTED_APPS_CLASS.error,
      attributes: { [DOM_ATTRIBUTE.role]: 'alert' },
    });
    const onSubmit = (): void => this.#connect();
    this.#form = id === CHATGPT_APP ? new TunnelForm(doc, { signal, openLink, onSubmit }) : null;
    this.#buttons = this.#createButtons();
    this.root = this.#createRoot();
  }

  update(reply: ConnectedAppsReply): void {
    const app = reply.apps.find(({ id }) => id === this.#options.id);
    if (!app) return;

    this.#graph = reply.graph;
    this.#tunnel = reply.tunnel;
    this.#updateLines(app.connections, reply);
    const view = rowView(app, reply);
    updateElement(this.#state, { text: view.text, hidden: view.text === '' });
    this.#updateButtons(view);
    this.#setDisabled(false);

    if (!this.#form) return;

    updateElement(this.#form.root, { hidden: !view.hasForm });
    this.#form.update(reply.tunnel);
  }

  showPending(action: ConnectedAppAction): void {
    this.showError('');
    updateElement(this.#state, { text: this.#pendingText(action), hidden: false });
    this.#setDisabled(true);
  }

  #pendingText(action: ConnectedAppAction): string {
    const hasDownload = this.#form !== null && action === 'connect' && this.#tunnel?.download !== undefined;
    return hasDownload ? TUNNEL_TEXT.downloading : PENDING_TEXT[action];
  }

  /** ChatGPT's form can't be filled in from outside, so its one unusual value is copied. */
  async #openPlugins(): Promise<void> {
    await copyText(this.#doc, this.#tunnel?.tunnelId ?? '');
    this.#options.openLink(OPENAI_PAGE.plugins);
  }

  /** Stays until the next click, while the state lines keep telling how the connections are. */
  showError(text: string): void {
    updateElement(this.#error, { text });
  }

  clearKey(): void {
    this.#form?.clearKey();
  }

  #connect(): void {
    if (this.#graph === null) return;

    this.#options.onAction({ action: 'connect', graph: this.#graph, ...this.#form?.read() });
  }

  #updateLines(connections: readonly AppConnection[], reply: ConnectedAppsReply): void {
    const servers = new Set(connections.map(({ server }) => server));

    for (const [server, line] of this.#lines) {
      if (servers.has(server)) continue;

      line.root.remove();
      this.#lines.delete(server);
    }

    for (const connection of connections) {
      this.#lineFor(connection).update(connectionView(this.#options.id, connection, reply));
    }
  }

  #lineFor(connection: AppConnection): ConnectionLine {
    const { server } = connection;
    const known = this.#lines.get(server);
    if (known) return known;

    const { signal, onAction } = this.#options;
    const onDisconnect = (): void => onAction({ action: 'disconnect', server });
    const line = new ConnectionLine(this.#doc, connection, { signal, onDisconnect });
    this.#lines.set(server, line);
    this.#graphs.append(line.root);
    return line;
  }

  #updateButtons({ connectLabel, canRepair, canForgetKey, canOpenPlugins }: RowView): void {
    const { connect, repair, forgetKey, openPlugins } = this.#buttons;
    updateElement(connect, { hidden: connectLabel === '', text: connectLabel });
    updateElement(repair, { hidden: !canRepair });
    updateElement(forgetKey, { hidden: !canForgetKey });
    updateElement(openPlugins, { hidden: !canOpenPlugins });
  }

  #setDisabled(isDisabled: boolean): void {
    const { connect, repair, forgetKey } = this.#buttons;
    for (const button of [connect, repair, forgetKey]) button.disabled = isDisabled;
    for (const line of this.#lines.values()) line.setDisabled(isDisabled);
  }

  #createButtons(): RowButtons {
    const { signal, onAction } = this.#options;
    const button = (label: string, onClick: () => void, className: string = CONNECTED_APPS_CLASS.button) =>
      createButton(this.#doc, { className, label, onClick, signal });
    return {
      connect: button('', () => this.#connect(), CONNECTED_APPS_CLASS.mainButton),
      repair: button(TEXT.repair, () => onAction({ action: 'repair' }), CONNECTED_APPS_CLASS.mainButton),
      forgetKey: button(TEXT.forgetKey, () => onAction({ action: 'forget-key' })),
      openPlugins: button(TUNNEL_TEXT.openPlugins, () => void this.#openPlugins()),
    };
  }

  #createRoot(): HTMLElement {
    const doc = this.#doc;
    const { name, about } = APP_TEXT[this.#options.id];
    const { connect, repair, forgetKey, openPlugins } = this.#buttons;
    const head = createElement(doc, 'div', {
      className: CONNECTED_APPS_CLASS.head,
      children: [
        createElement(doc, 'strong', { className: CONNECTED_APPS_CLASS.name, text: name }),
        createElement(doc, 'div', {
          className: CONNECTED_APPS_CLASS.controls,
          children: [openPlugins, forgetKey, repair, connect],
        }),
      ],
    });
    return createElement(doc, 'div', {
      className: CONNECTED_APPS_CLASS.row,
      attributes: { [DOM_ATTRIBUTE.role]: 'group', [DOM_ATTRIBUTE.ariaLabel]: name },
      children: [
        head,
        this.#graphs,
        this.#state,
        this.#error,
        createElement(doc, 'div', { className: CONNECTED_APPS_CLASS.about, text: about }),
        this.#form?.root,
      ],
    });
  }
}

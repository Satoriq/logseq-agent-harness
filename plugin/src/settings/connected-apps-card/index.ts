import { CONNECTED_APPS } from '../../../../core/src/contracts/connected-apps.ts';
import type {
  ConnectedAppId,
  ConnectedAppRequest,
  ConnectedAppsReply,
} from '../../../../core/src/contracts/connected-apps.ts';
import { errorMessage } from '../../../../core/src/shared/errors.ts';
import { Component } from '../../shared/dom/component.ts';
import { createElement, updateElement } from '../../shared/dom/element.ts';
import { createStatusLine, statusLineClassName } from '../../shared/dom/status-line.ts';
import type { StatusTone } from '../../shared/dom/status-line.ts';
import type { ConnectedAppClient } from '../../transport/orchestrator-client/connected-app-client.ts';
import { CONNECTED_APPS_KEY } from '../plugin-settings-schema/index.ts';
import { alwaysShown, watchSettingsSection } from '../settings-section/index.ts';
import { CONNECTED_APPS_CLASS, CONNECTED_APPS_TEXT as TEXT, IDLE_POLL_MS } from './connected-apps-card-constants.ts';
import { ConnectionRow } from './connection-row.ts';
import { connectionsFailure, pollDelay } from './connection-view.ts';

export type ConnectedAppsCardOptions = {
  doc: Document;
  /** Another Logseq window has the Orchestrator, and the apps with it. Null when none has. */
  otherWindow?: () => { graph: string | null } | null;
  /** Null when no Orchestrator is configured. */
  client: () => Pick<ConnectedAppClient, 'list' | 'change'> | null;
  openLink: (url: string) => void;
};

/**
 * The apps that use the notes through the Orchestrator, on Logseq's settings page: connect the open graph to one,
 * disconnect a graph, and see how each connection is. The card asks the Orchestrator again while it is open, so the states stay true.
 */
export class ConnectedAppsCard extends Component {
  readonly #options: ConnectedAppsCardOptions;
  readonly #rows: ReadonlyMap<ConnectedAppId, ConnectionRow>;
  readonly #list: HTMLElement;
  readonly #howToUse: HTMLElement;
  readonly #status: HTMLElement;
  #pollTimer: ReturnType<typeof setTimeout> | undefined;
  #isBusy = false;
  /** Goes up with every click, so an answer from before it is dropped. */
  #changeCount = 0;

  constructor(options: ConnectedAppsCardOptions) {
    const { doc } = options;
    const howToUse = createElement(doc, 'div', { className: CONNECTED_APPS_CLASS.howToUse });
    const list = createElement(doc, 'div', {
      ...{ className: CONNECTED_APPS_CLASS.rows, hidden: true, children: [howToUse] },
    });
    const status = createStatusLine(doc, TEXT.loading);
    super(createElement(doc, 'section', { className: CONNECTED_APPS_CLASS.card, children: [status, list] }));
    this.#options = options;
    this.#list = list;
    this.#howToUse = howToUse;
    this.#status = status;
    this.#rows = new Map(CONNECTED_APPS.map((id) => [id, this.#createRow(id)]));
    list.append(...[...this.#rows.values()].map((row) => row.root));
    void this.#refresh();
  }

  override destroy(): void {
    clearTimeout(this.#pollTimer);
    super.destroy();
  }

  #createRow(id: ConnectedAppId): ConnectionRow {
    return new ConnectionRow(this.#options.doc, {
      id,
      signal: this.signal,
      openLink: this.#options.openLink,
      onAction: (request) => void this.#change(id, request),
    });
  }

  async #refresh(): Promise<void> {
    const client = this.#options.client();
    const changeCount = this.#changeCount;

    if (!client) {
      const other = this.#options.otherWindow?.();
      this.#showProblem(other ? TEXT.otherWindow(other.graph) : TEXT.noOrchestrator);
      return;
    }

    try {
      const reply = await client.list();
      if (!this.#isBusy && changeCount === this.#changeCount) this.#render(reply);
    } catch (error) {
      this.#showProblem(connectionsFailure(error));
    }
  }

  /** One click at a time. The answer already holds the new state. */
  async #change(id: ConnectedAppId, request: ConnectedAppRequest): Promise<void> {
    const client = this.#options.client();
    const row = this.#rows.get(id);
    if (this.#isBusy || !client || !row) return;

    this.#isBusy = true;
    this.#changeCount += 1;
    row.showPending(request.action);

    try {
      const reply = await client.change(id, request);
      row.clearKey();
      this.#render(reply);
    } catch (error) {
      row.showError(errorMessage(error, TEXT.failed));
    } finally {
      this.#isBusy = false;
    }

    // Also after a failure: the row then says how the connection is now.
    await this.#refresh();
  }

  #render(reply: ConnectedAppsReply): void {
    if (this.signal.aborted) return;

    for (const row of this.#rows.values()) row.update(reply);

    const { graph } = reply;
    updateElement(this.#howToUse, { hidden: graph === null, text: graph === null ? '' : TEXT.howToUse(graph) });
    updateElement(this.#list, { hidden: false });
    this.#setStatus('');
    this.#pollLater(pollDelay(reply));
  }

  /** Without an answer the rows would show an old state, so they are hidden. */
  #showProblem(text: string): void {
    if (this.signal.aborted) return;

    updateElement(this.#list, { hidden: true });
    this.#setStatus(text, 'bad');
    this.#pollLater(IDLE_POLL_MS);
  }

  #setStatus(text: string, tone: StatusTone = 'neutral'): void {
    updateElement(this.#status, { text, className: statusLineClassName(tone) });
  }

  #pollLater(delay: number): void {
    clearTimeout(this.#pollTimer);
    this.#pollTimer = setTimeout(() => void this.#refresh(), delay);
  }
}

/** Mounts the card under the "Connected apps" heading whenever the settings page shows. */
export function watchConnectedAppsSettings(options: ConnectedAppsCardOptions): () => void {
  const section = watchSettingsSection({
    doc: options.doc,
    headingKey: CONNECTED_APPS_KEY,
    identity: alwaysShown,
    create: () => new ConnectedAppsCard(options),
  });
  return () => section.stop();
}

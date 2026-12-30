import type { AppConnection } from '../../../../core/src/contracts/connected-apps.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, DOM_ATTRIBUTE, updateElement } from '../../shared/dom/element.ts';
import { CONNECTED_APPS_CLASS, CONNECTED_APPS_TEXT as TEXT } from './connected-apps-card-constants.ts';
import type { ConnectionView } from './connection-view.ts';

export type ConnectionLineOptions = { signal: AbortSignal; onDisconnect: () => void };

/** One graph of one app: the graph, the name the app has for it, how the connection is, and its button. */
export class ConnectionLine {
  readonly root: HTMLElement;
  readonly #dot: HTMLElement;
  readonly #state: HTMLElement;
  readonly #disconnect: HTMLButtonElement;

  constructor(doc: Document, { server, graph }: AppConnection, { signal, onDisconnect }: ConnectionLineOptions) {
    this.#dot = createElement(doc, 'span', {
      className: CONNECTED_APPS_CLASS.dot,
      attributes: { [DOM_ATTRIBUTE.ariaHidden]: 'true' },
    });
    this.#state = createElement(doc, 'div', {
      className: CONNECTED_APPS_CLASS.state,
      attributes: { [DOM_ATTRIBUTE.role]: 'status', [DOM_ATTRIBUTE.ariaLive]: 'polite' },
    });
    this.#disconnect = createButton(doc, {
      ...{ className: CONNECTED_APPS_CLASS.button, label: TEXT.disconnect, signal },
      onClick: onDisconnect,
    });
    const names = createElement(doc, 'div', {
      children: [
        graph === null ? null : createElement(doc, 'span', { text: `${graph} ` }),
        createElement(doc, 'code', { className: CONNECTED_APPS_CLASS.server, text: server }),
      ],
    });
    this.root = createElement(doc, 'div', {
      className: CONNECTED_APPS_CLASS.graph,
      attributes: { [DOM_ATTRIBUTE.role]: 'group', [DOM_ATTRIBUTE.ariaLabel]: server },
      children: [
        this.#dot,
        createElement(doc, 'div', { className: CONNECTED_APPS_CLASS.graphText, children: [names, this.#state] }),
        this.#disconnect,
      ],
    });
  }

  update({ text, tone }: ConnectionView): void {
    // The same text again would be read out again.
    if (this.#state.textContent !== text) updateElement(this.#state, { text });

    updateElement(this.#dot, { dataset: { state: tone } });
  }

  setDisabled(isDisabled: boolean): void {
    this.#disconnect.disabled = isDisabled;
  }
}

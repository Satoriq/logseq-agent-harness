import {
  MAX_MCP_SERVER_NAME_CHARS,
  MAX_MCP_SERVER_URL_CHARS,
  MAX_MCP_TOKEN_CHARS,
} from '../../../../core/src/contracts/mcp-servers.ts';
import type { NewMcpServer } from '../../../../core/src/contracts/mcp-servers.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, DOM_ATTRIBUTE } from '../../shared/dom/element.ts';
import { createStatusLine } from '../../shared/dom/status-line.ts';
import { settingsInput, stackedField } from '../settings-field.ts';
import { KNOWN_SERVICES, serviceAt } from './known-services.ts';
import type { KnownService } from './known-services.ts';
import { MCP_DIALOG_CLASS, MCP_DIALOG_TEXT, MCP_FIELD } from './mcp-picker-constants.ts';
import { bareToken } from './server-input-check.ts';

type FieldName = keyof typeof MCP_FIELD;

const MAX_CHARS: Readonly<Record<FieldName, number>> = {
  name: MAX_MCP_SERVER_NAME_CHARS,
  url: MAX_MCP_SERVER_URL_CHARS,
  token: MAX_MCP_TOKEN_CHARS,
  clientId: MAX_MCP_TOKEN_CHARS,
  clientSecret: MAX_MCP_TOKEN_CHARS,
};

/** What is typed stays while the window around it is drawn again. It is never saved in the panel. */
export class McpServerForm {
  readonly root: HTMLElement;
  readonly #doc: Document;
  readonly #inputs: Readonly<Record<FieldName, HTMLInputElement>>;
  /** How the service at the typed address lets people in, if it is a known one. */
  readonly #accessHint: HTMLElement;

  constructor(doc: Document, { signal, onEnter }: { signal: AbortSignal; onEnter: () => void }) {
    this.#doc = doc;
    this.#accessHint = createStatusLine(doc, '');
    this.#inputs = {
      name: this.#input('name'),
      url: this.#input('url'),
      token: this.#input('token'),
      clientId: this.#input('clientId'),
      clientSecret: this.#input('clientSecret'),
    };
    const more = createElement(doc, 'details', {
      children: [
        createElement(doc, 'summary', { text: MCP_DIALOG_TEXT.more }),
        createStatusLine(doc, MCP_DIALOG_TEXT.moreHint),
        this.#field('clientId'),
        this.#field('clientSecret'),
      ],
    });
    const isOwnKey = (target: EventTarget | null): boolean =>
      target === more.firstElementChild || target instanceof HTMLButtonElement;
    this.root = createElement(doc, 'div', {
      className: MCP_DIALOG_CLASS.form,
      children: [
        this.#services(signal),
        this.#field('name'),
        this.#field('url'),
        this.#field('token'),
        this.#accessHint,
        more,
      ],
    });
    this.#inputs.url.addEventListener('input', () => this.#updateHint(), { signal });
    this.#updateHint();
    this.root.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Enter' || event.isComposing || isOwnKey(event.target)) return;

        event.preventDefault();
        onEnter();
      },
      { signal },
    );
  }

  /** Null while the name or the address is missing. */
  get server(): NewMcpServer | null {
    const value = (name: FieldName): string => this.#inputs[name].value.trim();
    const [name, url] = [value('name'), value('url')];
    if (name === '' || url === '') return null;

    return {
      name,
      url,
      token: bareToken(value('token')),
      clientId: value('clientId'),
      clientSecret: value('clientSecret'),
    };
  }

  fill(server: NewMcpServer): void {
    const { name, url, token = '', clientId = '', clientSecret = '' } = server;
    const values: Readonly<Record<FieldName, string>> = { name, url, token, clientId, clientSecret };
    for (const [field, input] of Object.entries(this.#inputs)) input.value = values[field as FieldName];

    this.#updateHint();
  }

  focus(): void {
    this.#inputs.name.focus();
  }

  #services(signal: AbortSignal): HTMLElement {
    return createElement(this.#doc, 'div', {
      className: MCP_DIALOG_CLASS.services,
      attributes: { [DOM_ATTRIBUTE.role]: 'group', [DOM_ATTRIBUTE.ariaLabel]: MCP_DIALOG_TEXT.services },
      children: KNOWN_SERVICES.map((service) =>
        createButton(this.#doc, {
          ...{ className: MCP_DIALOG_CLASS.otherButton, label: service.name, signal },
          title: MCP_DIALOG_TEXT.useService(service.name),
          onClick: () => this.#use(service),
        }),
      ),
    });
  }

  /** A token that was typed for another service goes. */
  #use({ name, url }: KnownService): void {
    this.fill({ name, url });
    this.#inputs.token.focus();
  }

  #updateHint(): void {
    const service = serviceAt(this.#inputs.url.value.trim());
    this.#accessHint.textContent = service ? MCP_DIALOG_TEXT.accessHint[service.access] : '';
    this.#accessHint.hidden = !service;
  }

  #input(name: FieldName): HTMLInputElement {
    return settingsInput(this.#doc, { ...MCP_FIELD[name], maxLength: MAX_CHARS[name] });
  }

  #field(name: FieldName): HTMLElement {
    return stackedField(this.#doc, { label: MCP_FIELD[name].label, control: this.#inputs[name] });
  }
}

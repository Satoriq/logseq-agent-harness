import {
  MAX_MCP_SERVER_NAME_CHARS,
  MAX_MCP_SERVER_URL_CHARS,
  MAX_MCP_TOKEN_CHARS,
} from '../../../../core/src/contracts/mcp-servers.ts';
import type { NewMcpServer } from '../../../../core/src/contracts/mcp-servers.ts';
import { createElement } from '../../shared/dom/element.ts';
import { createStatusLine } from '../../shared/dom/status-line.ts';
import { settingsInput, stackedField } from '../settings-field.ts';
import { MCP_DIALOG_CLASS, MCP_DIALOG_TEXT, MCP_FIELD } from './mcp-picker-constants.ts';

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

  constructor(doc: Document, { signal, onEnter }: { signal: AbortSignal; onEnter: () => void }) {
    this.#doc = doc;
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
    this.root = createElement(doc, 'div', {
      className: MCP_DIALOG_CLASS.form,
      children: [this.#field('name'), this.#field('url'), this.#field('token'), more],
    });
    this.root.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Enter' || event.isComposing || event.target === more.firstElementChild) return;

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

    return { name, url, token: value('token'), clientId: value('clientId'), clientSecret: value('clientSecret') };
  }

  focus(): void {
    this.#inputs.name.focus();
  }

  #input(name: FieldName): HTMLInputElement {
    return settingsInput(this.#doc, { ...MCP_FIELD[name], maxLength: MAX_CHARS[name] });
  }

  #field(name: FieldName): HTMLElement {
    return stackedField(this.#doc, { label: MCP_FIELD[name].label, control: this.#inputs[name] });
  }
}

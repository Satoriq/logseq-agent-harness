import { isTunnelId } from '../../../../core/src/contracts/connected-apps.ts';
import type { TunnelStatus } from '../../../../core/src/contracts/connected-apps.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, DOM_ATTRIBUTE, updateElement } from '../../shared/dom/element.ts';
import { BYTES_PER_MB } from '../helper-app-card/helper-app-card-constants.ts';
import {
  CONNECTED_APPS_CLASS,
  OPENAI_KEY_START,
  OPENAI_PAGE,
  TUNNEL_TEXT as TEXT,
} from './connected-apps-card-constants.ts';

export type TunnelFormOptions = { signal: AbortSignal; openLink: (url: string) => void; onSubmit: () => void };
export type TunnelInput = { tunnelId?: string; tunnelKey?: string };

type FieldOptions = { type: 'text' | 'password'; label: string; placeholder: string };

function keyStepText({ hasKey, isKeyUnencrypted }: TunnelStatus): string {
  if (!hasKey) return TEXT.key;

  return isKeyUnencrypted ? TEXT.keySavedUnencrypted : TEXT.keySaved;
}

/** Which field a pasted text belongs in, whichever one has the cursor. Null for anything else. */
export function pastedPart(text: string): keyof TunnelInput | null {
  if (text.startsWith(OPENAI_KEY_START)) return 'tunnelKey';

  return isTunnelId(text) ? 'tunnelId' : null;
}

/** The two values for ChatGPT's site. The fields are made once, so a status update never clears what is typed. */
export class TunnelForm {
  readonly root: HTMLElement;
  readonly #doc: Document;
  readonly #options: TunnelFormOptions;
  readonly #keyStep: HTMLElement;
  readonly #download: HTMLElement;
  readonly #id: HTMLInputElement;
  readonly #key: HTMLInputElement;
  #hasSavedKey = false;

  constructor(doc: Document, options: TunnelFormOptions) {
    this.#doc = doc;
    this.#options = options;
    this.#keyStep = createElement(doc, 'div');
    this.#download = createElement(doc, 'div', { className: CONNECTED_APPS_CLASS.about });
    this.#id = this.#createInput({ type: 'text', label: TEXT.idLabel, placeholder: TEXT.idPlaceholder });
    this.#key = this.#createInput({ type: 'password', label: TEXT.keyLabel, placeholder: TEXT.keyPlaceholder });
    this.root = createElement(doc, 'div', {
      className: CONNECTED_APPS_CLASS.form,
      children: [
        createElement(doc, 'div', { text: TEXT.id }),
        this.#createField(this.#id, TEXT.createTunnel, OPENAI_PAGE.tunnels),
        this.#keyStep,
        this.#createField(this.#key, TEXT.createKey, OPENAI_PAGE.keys),
        this.#download,
      ],
    });
  }

  update(tunnel: TunnelStatus): void {
    const { download, hasKey, tunnelId } = tunnel;
    this.#hasSavedKey = hasKey;
    updateElement(this.#keyStep, { text: keyStepText(tunnel) });
    updateElement(this.#download, {
      hidden: !download,
      text: download ? TEXT.download(download.version, Math.round(download.bytes / BYTES_PER_MB)) : '',
    });
    // The saved id is no secret, but typing in the field comes first.
    if (this.#id.value === '' && this.#doc.activeElement !== this.#id) this.#id.value = tunnelId ?? '';
  }

  /** Empty fields are left out: the Orchestrator then uses what it has saved. */
  read(): TunnelInput {
    const tunnelId = this.#id.value.trim();
    const tunnelKey = this.#key.value.trim();
    return { ...(tunnelId ? { tunnelId } : {}), ...(tunnelKey ? { tunnelKey } : {}) };
  }

  /** The Orchestrator has the key now, so the page does not keep it. */
  clearKey(): void {
    this.#key.value = '';
  }

  /** Puts an id or a key in its own field, and connects as soon as both are there. */
  #handlePaste(event: ClipboardEvent): void {
    const text = event.clipboardData?.getData('text/plain').trim() ?? '';
    const part = pastedPart(text);
    if (part === null) return;

    event.preventDefault();
    const input = part === 'tunnelId' ? this.#id : this.#key;
    input.value = text;

    const hasKey = this.#key.value !== '' || this.#hasSavedKey;
    if (hasKey && isTunnelId(this.#id.value.trim())) this.#options.onSubmit();
  }

  #createField(input: HTMLInputElement, label: string, url: string): HTMLElement {
    const { signal, openLink } = this.#options;
    const link = createButton(this.#doc, {
      ...{ className: CONNECTED_APPS_CLASS.button, label, title: url, signal },
      onClick: () => openLink(url),
    });
    return createElement(this.#doc, 'div', { className: CONNECTED_APPS_CLASS.field, children: [input, link] });
  }

  #createInput({ type, label, placeholder }: FieldOptions): HTMLInputElement {
    const { signal, onSubmit } = this.#options;
    const input = createElement(this.#doc, 'input', {
      className: CONNECTED_APPS_CLASS.input,
      attributes: {
        [DOM_ATTRIBUTE.type]: type,
        [DOM_ATTRIBUTE.autocomplete]: 'off',
        [DOM_ATTRIBUTE.spellcheck]: String(false),
        [DOM_ATTRIBUTE.placeholder]: placeholder,
        [DOM_ATTRIBUTE.ariaLabel]: label,
      },
    });

    const submitOnEnter = (event: KeyboardEvent): void => {
      if (event.key !== 'Enter' || event.isComposing) return;

      event.preventDefault();
      onSubmit();
    };

    input.addEventListener('keydown', submitOnEnter, { signal });
    input.addEventListener('paste', (event) => this.#handlePaste(event), { signal });
    return input;
  }
}

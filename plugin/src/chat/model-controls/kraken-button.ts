import { createButton } from '../../shared/dom/buttons.ts';
import { DOM_ATTRIBUTE, setAttributes, updateElement } from '../../shared/dom/element.ts';
import { listen } from '../../shared/dom/events.ts';
import { icon } from '../../shared/icon-library/index.ts';
import { MODEL_CONTROLS_CLASS, MODEL_CONTROLS_TEXT } from './model-controls-constants.ts';

const CLASS = MODEL_CONTROLS_CLASS;
const TEXT = MODEL_CONTROLS_TEXT.kraken;

export type KrakenButtonOptions = {
  doc: Document;
  signal: AbortSignal;
  isBrowserLocal: boolean;
  openSettings: () => void;
};

/**
 * Sends Kraken through the notes, and the web, before the next message is answered. For one message only, because one
 * run reads a lot. A right click opens its settings.
 */
export class KrakenButton {
  readonly root: HTMLButtonElement;
  #isOn = false;

  constructor({ doc, signal, isBrowserLocal, openSettings }: KrakenButtonOptions) {
    this.root = createButton(doc, {
      className: CLASS.kraken,
      title: TEXT.off,
      icon: icon(doc, 'kraken'),
      pressed: false,
      signal,
      onClick: () => this.set(!this.#isOn),
    });
    // The browser engine has no second agent.
    updateElement(this.root, { hidden: isBrowserLocal });
    this.set(false);
    this.#bindSettings(signal, openSettings);
  }

  get isOn(): boolean {
    return this.#isOn;
  }

  set(isOn: boolean): void {
    this.#isOn = isOn;
    updateElement(this.root, { title: isOn ? TEXT.on : TEXT.off });
    this.root.classList.toggle(CLASS.on, isOn);
    setAttributes(this.root, {
      [DOM_ATTRIBUTE.ariaPressed]: String(isOn),
      [DOM_ATTRIBUTE.ariaLabel]: TEXT.title,
    });
  }

  /** Neither Logseq's own menu nor the system's opens as well. */
  #bindSettings(signal: AbortSignal, openSettings: () => void): void {
    const handleContextMenu = (event: Event): void => {
      event.preventDefault();
      event.stopPropagation();
      openSettings();
    };

    listen({ target: this.root, type: 'contextmenu', listener: handleContextMenu, signal });
  }
}

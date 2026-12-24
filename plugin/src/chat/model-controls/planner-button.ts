import { createButton } from '../../shared/dom/buttons.ts';
import { DOM_ATTRIBUTE, setAttributes, updateElement } from '../../shared/dom/element.ts';
import { icon } from '../../shared/icon-library/index.ts';
import { MODEL_CONTROLS_CLASS, MODEL_CONTROLS_TEXT } from './model-controls-constants.ts';

const CLASS = MODEL_CONTROLS_CLASS;
const TEXT = MODEL_CONTROLS_TEXT.planner;

export type PlannerButtonOptions = { doc: Document; signal: AbortSignal; isBrowserLocal: boolean };

/**
 * Lets a separate agent plan the next message before the work starts. Both are the model that the user chose for the
 * chat. For one message only, like Kraken.
 */
export class PlannerButton {
  readonly root: HTMLButtonElement;
  #isOn = false;

  constructor({ doc, signal, isBrowserLocal }: PlannerButtonOptions) {
    this.root = createButton(doc, {
      className: CLASS.plan,
      title: TEXT.off,
      icon: icon(doc, 'plan'),
      pressed: false,
      signal,
      onClick: () => this.set(!this.#isOn),
    });
    // The browser engine has no second agent.
    updateElement(this.root, { hidden: isBrowserLocal });
    this.set(false);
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
}

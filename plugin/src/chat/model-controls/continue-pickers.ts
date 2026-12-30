import type { OtherModel } from '../../../../core/src/contracts/chat-records.ts';
import type { ModelInfo } from '../../contracts/plugin-contracts.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, DOM_ATTRIBUTE, setAttributes } from '../../shared/dom/element.ts';
import { icon } from '../../shared/icon-library/index.ts';
import { EFFORT_LABEL } from '../../shared/popup-menu/index.ts';
import { menuActionRow, type SectionPlace } from '../../shared/popup-menu/menu-section.ts';
import { POPUP_MENU_ATTRIBUTE, POPUP_MENU_SELECTOR } from '../../shared/popup-menu/popup-menu-constants.ts';
import { CONTINUE_TEXT as TEXT, ENGINE_CHEVRON_SIZE, MODEL_CONTROLS_CLASS } from './model-controls-constants.ts';
import { offeredEffort } from './model-controls-view.ts';

/** The other one of the two providers that Continue can use, and what it offers. */
export type Destination = { provider: OtherModel['provider']; models: ModelInfo[]; label: string };

type PickerItem = { label: string; onPick: () => void };
type Picker = {
  caption: string;
  /** For screen readers. */
  name: string;
  current: () => string;
  items: () => PickerItem[];
};
type PickerRowOptions = { place: SectionPlace; pickers: Picker[]; isDisabled?: boolean };
type ModelPickerOptions = Pick<PickerRowOptions, 'place' | 'isDisabled'> & {
  destination: Destination;
  choice: OtherModel;
  names: { model: string; effort: string };
  onChange: (choice: OtherModel) => void;
};

export function firstChoice({ provider, models }: Destination): OtherModel {
  const [model] = models;
  return { provider, model: model?.id ?? '', effort: offeredEffort(model, 'auto') };
}

/** Buttons side by side. The choices of one open under them, and opening another closes it. */
class PickerRow {
  readonly root: HTMLElement;
  readonly #options: PickerRowOptions;
  readonly #buttons: { picker: Picker; button: HTMLButtonElement }[];
  readonly #list: HTMLElement;

  constructor(options: PickerRowOptions) {
    const { place, pickers } = options;
    const { doc } = place;
    this.#options = options;
    this.#list = createElement(doc, 'div');
    this.#buttons = pickers.map((picker) => ({ picker, button: this.#createButton(picker) }));
    const columns = this.#buttons.map(({ picker, button }) =>
      createElement(doc, 'div', { text: picker.caption, children: [button] }),
    );
    this.root = createElement(doc, 'div', {
      children: [
        createElement(doc, 'div', { className: MODEL_CONTROLS_CLASS.continueModel, children: columns }),
        this.#list,
      ],
    });
    this.#paint();
  }

  #createButton(picker: Picker): HTMLButtonElement {
    const { place, isDisabled } = this.#options;
    const button = createButton(place.doc, {
      className: MODEL_CONTROLS_CLASS.continuePicker,
      title: picker.name,
      content: [],
      disabled: isDisabled === true,
      signal: place.menu.signal,
      onClick: () => {
        const wasOpen = button.ariaExpanded === String(true);
        this.#close();
        if (!wasOpen) this.#open(picker, button);
      },
    });
    setAttributes(button, {
      [DOM_ATTRIBUTE.ariaLabel]: picker.name,
      [DOM_ATTRIBUTE.ariaExpanded]: String(false),
      [POPUP_MENU_ATTRIBUTE.item]: true,
    });
    return button;
  }

  #open(picker: Picker, button: HTMLButtonElement): void {
    const { place } = this.#options;
    const current = picker.current();
    setAttributes(button, { [DOM_ATTRIBUTE.ariaExpanded]: String(true) });
    this.#list.replaceChildren(
      ...picker.items().map(({ label, onPick }) =>
        menuActionRow(place, {
          label,
          title: label,
          isOn: label === current,
          onClick: () => {
            onPick();
            this.#close();
            this.#paint();
            button.focus();
          },
        }),
      ),
    );
    place.menu.layout();
    this.#list.querySelector<HTMLElement>(POPUP_MENU_SELECTOR.enabledItem)?.focus();
  }

  #close(): void {
    this.#list.replaceChildren();

    for (const { button } of this.#buttons) {
      setAttributes(button, { [DOM_ATTRIBUTE.ariaExpanded]: String(false) });
    }

    this.#options.place.menu.layout();
  }

  #paint(): void {
    const { doc } = this.#options.place;

    for (const { picker, button } of this.#buttons) {
      const text = picker.current();
      button.title = text;
      button.replaceChildren(createElement(doc, 'span', { text }), icon(doc, 'chevron', ENGINE_CHEVRON_SIZE));
    }
  }
}

export function createPicker(place: SectionPlace, picker: Picker): HTMLElement {
  return new PickerRow({ place, pickers: [picker] }).root;
}

/** The model and the effort of the other provider. */
export function createModelPickers(options: ModelPickerOptions): HTMLElement {
  const { place, destination, names, isDisabled, onChange } = options;
  let { choice } = options;

  const change = (changed: Partial<OtherModel>): void => {
    choice = { ...choice, ...changed };
    onChange(choice);
  };

  const modelInfo = (): ModelInfo | undefined => destination.models.find((model) => model.id === choice.model);

  const model: Picker = {
    caption: destination.label,
    name: names.model,
    current: () => modelInfo()?.label ?? TEXT.noModel,
    items: () =>
      destination.models.map((offered) => ({
        label: offered.label,
        onPick: () => change({ model: offered.id, effort: offeredEffort(offered, choice.effort) }),
      })),
  };
  const effort: Picker = {
    caption: TEXT.effort,
    name: names.effort,
    current: () => EFFORT_LABEL[choice.effort],
    items: () =>
      (modelInfo()?.efforts ?? []).map((offered) => ({
        label: EFFORT_LABEL[offered],
        onPick: () => change({ effort: offered }),
      })),
  };
  return new PickerRow({ place, pickers: [model, effort], ...(isDisabled ? { isDisabled } : {}) }).root;
}

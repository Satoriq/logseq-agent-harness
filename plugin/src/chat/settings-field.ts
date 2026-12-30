import { classNames } from '../shared/dom/class-names.ts';
import { createElement, DOM_ATTRIBUTE } from '../shared/dom/element.ts';
import { picker } from '../shared/popup-menu/index.ts';
import type { MenuRow } from '../shared/popup-menu/index.ts';
import { CHAT_OPTIONS_CLASS, CHAT_OPTIONS_ROLE } from './chat-options-dialog-constants.ts';

/** Rows of a settings dialog: a name with its explanation, and the control beside them. */

export type ChoiceOptions = { label: string; hint: string; shown: string; value: string; rows: () => MenuRow[] };
type FieldOptions = { label: string; hint: string; control: HTMLElement };
type ToggleOptions = {
  label: string;
  hint: string;
  isOn: boolean;
  disabled?: boolean;
  signal: AbortSignal;
  onToggle: () => void;
};

export function settingsField(doc: Document, { label, hint, control }: FieldOptions): HTMLElement {
  const text = createElement(doc, 'div', {
    className: CHAT_OPTIONS_CLASS.fieldText,
    children: [
      createElement(doc, 'div', { className: CHAT_OPTIONS_CLASS.settingTitle, text: label }),
      hint ? createElement(doc, 'div', { className: CHAT_OPTIONS_CLASS.hint, text: hint }) : null,
    ],
  });
  return createElement(doc, 'div', { className: CHAT_OPTIONS_CLASS.field, children: [text, control] });
}

/** A name with its control under it, for a control that needs the whole width. */
export function stackedField(
  doc: Document,
  { label, control, hint }: Omit<FieldOptions, 'hint'> & { hint?: string },
): HTMLElement {
  return createElement(doc, 'div', {
    className: CHAT_OPTIONS_CLASS.fieldStack,
    children: [
      createElement(doc, 'div', { className: CHAT_OPTIONS_CLASS.settingTitle, text: label }),
      control,
      hint ? createElement(doc, 'div', { className: CHAT_OPTIONS_CLASS.hint, text: hint }) : null,
    ],
  });
}

type TextBoxOptions = { label: string; placeholder?: string; maxLength: number };

export function settingsInput(
  doc: Document,
  {
    label,
    placeholder,
    maxLength,
    type,
  }: TextBoxOptions & { type: 'text' | 'url' | 'password' | 'date' | 'time' | 'number' },
): HTMLInputElement {
  return createElement(doc, 'input', {
    className: CHAT_OPTIONS_CLASS.input,
    attributes: {
      maxlength: maxLength,
      [DOM_ATTRIBUTE.type]: type,
      [DOM_ATTRIBUTE.placeholder]: placeholder,
      [DOM_ATTRIBUTE.autocomplete]: 'off',
      [DOM_ATTRIBUTE.spellcheck]: 'false',
      [DOM_ATTRIBUTE.ariaLabel]: label,
    },
  });
}

export function settingsTextArea(
  doc: Document,
  { label, placeholder, maxLength, rows }: TextBoxOptions & { rows: number },
): HTMLTextAreaElement {
  return createElement(doc, 'textarea', {
    className: CHAT_OPTIONS_CLASS.instructions,
    attributes: {
      rows,
      maxlength: maxLength,
      [DOM_ATTRIBUTE.placeholder]: placeholder,
      [DOM_ATTRIBUTE.ariaLabel]: label,
    },
  });
}

/** A list of choices with the one in use shown. */
export function settingsChoice(doc: Document, { label, hint, shown, value, rows }: ChoiceOptions): HTMLElement {
  const control = picker(doc, { className: CHAT_OPTIONS_CLASS.fieldPicker, title: label, rows });
  control.set(shown, value);
  return settingsField(doc, { label, hint, control: control.root });
}

/** The caller draws the row again after a change. */
export function settingsToggle(doc: Document, options: ToggleOptions): HTMLElement {
  const { label, hint, isOn, signal, onToggle } = options;
  const knob = createElement(doc, 'span', {
    className: classNames(CHAT_OPTIONS_CLASS.switch, { [CHAT_OPTIONS_CLASS.switchOn]: isOn }),
  });
  const button = createElement(doc, 'button', {
    className: CHAT_OPTIONS_CLASS.switchButton,
    title: label,
    attributes: {
      [DOM_ATTRIBUTE.type]: 'button',
      [DOM_ATTRIBUTE.role]: CHAT_OPTIONS_ROLE.switch,
      [DOM_ATTRIBUTE.ariaChecked]: String(isOn),
    },
    children: [knob],
  });
  button.disabled = options.disabled ?? false;
  button.addEventListener('click', onToggle, { signal });
  return settingsField(doc, { label, hint, control: button });
}

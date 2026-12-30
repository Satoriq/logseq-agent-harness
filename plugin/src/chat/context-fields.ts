import { createElement } from '../shared/dom/element.ts';
import { picker } from '../shared/popup-menu/index.ts';
import type { MenuRow } from '../shared/popup-menu/index.ts';
import { CONTEXT_POPOVER_CLASS } from './context-popover-constants.ts';

/** Parts that every section of the Context window is made of, so they all look alike. */

export function contextText(doc: Document, className: string, text: string): HTMLDivElement {
  return createElement(doc, 'div', { className, text });
}

export function contextSection(doc: Document, className: string, title: string): HTMLElement {
  return createElement(doc, 'section', {
    className,
    children: [contextText(doc, CONTEXT_POPOVER_CLASS.sectionTitle, title)],
  });
}

/** A name with its control beside it, and a line about it under both. */
export function contextField(
  doc: Document,
  { label, control, hint }: { label: string; control: HTMLElement; hint?: string },
): HTMLElement {
  return createElement(doc, 'div', {
    className: CONTEXT_POPOVER_CLASS.field,
    children: [
      createElement(doc, 'span', { className: CONTEXT_POPOVER_CLASS.toggleName, text: label }),
      control,
      hint ? contextText(doc, CONTEXT_POPOVER_CLASS.toggleHint, hint) : null,
    ],
  });
}

export type ContextChoice = { value: string; label: string };
type ChoiceOptions = {
  label: string;
  hint?: string;
  choices: readonly ContextChoice[];
  value: string;
  onPick: (value: string) => void;
};

/** A list of choices in the panel's own menu, with the one in use shown. */
export function contextChoice(doc: Document, options: ChoiceOptions): HTMLElement {
  const { label, hint, choices, value, onPick } = options;

  const rows = (): MenuRow[] =>
    choices.map((choice) => ({
      ...{ kind: 'item', label: choice.label, value: choice.value, on: choice.value === value },
      pick: () => onPick(choice.value),
    }));

  const control = picker(doc, { className: CONTEXT_POPOVER_CLASS.picker, title: label, rows });
  control.set(choices.find((choice) => choice.value === value)?.label ?? '', value);
  control.root.disabled = choices.length < 2;
  return contextField(doc, { label, control: control.root, ...(hint === undefined ? {} : { hint }) });
}

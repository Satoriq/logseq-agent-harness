import { createElement, setAttributes } from '../../shared/dom/element.ts';
import type { MenuRow } from '../../shared/popup-menu/index.ts';
import { settingsChoice, settingsField, settingsInput, settingsToggle, stackedField } from '../settings-field.ts';
import type { JobDraft } from './job-draft.ts';
import { JOBS_CLASS } from './jobs-dialog-constants.ts';

/** What the parts of the form share. */
export type FormContext = {
  doc: Document;
  signal: AbortSignal;
  draft: JobDraft;
  /** Changes the draft and draws the form again. */
  change: (patch: Partial<JobDraft>) => void;
  /** Takes over what is typed. The box stays as it is. */
  typed: (patch: Partial<JobDraft>) => void;
};

type BoxOptions = {
  label: string;
  hint?: string;
  value: string;
  maxLength: number;
  placeholder?: string;
  onInput: (value: string) => void;
};

type ShortBoxOptions = Omit<BoxOptions, 'maxLength' | 'placeholder'> & {
  type: 'date' | 'time' | 'number';
  range?: readonly [number, number];
};

type ChoiceOptions<Value extends string> = {
  label: string;
  hint?: string;
  value: Value;
  labels: Readonly<Record<Value, string>>;
  /** All of `labels` without it. */
  offered?: readonly Value[];
  pick: (value: Value) => void;
};

const SHORT_BOX_CHARS = 10;

export function listen(
  { signal }: FormContext,
  box: HTMLInputElement | HTMLTextAreaElement,
  onInput: (value: string) => void,
): void {
  box.addEventListener('input', () => onInput(box.value), { signal });
}

/** A line of text over the whole width. */
export function textField(form: FormContext, options: BoxOptions): HTMLElement {
  const { label, hint, value, maxLength, placeholder, onInput } = options;
  const box = settingsInput(form.doc, { label, maxLength, type: 'text', ...(placeholder ? { placeholder } : {}) });
  box.value = value;
  listen(form, box, onInput);
  return stackedField(form.doc, { label, control: box, ...(hint ? { hint } : {}) });
}

/** A date, a time or a number, beside its name. */
export function shortField(form: FormContext, options: ShortBoxOptions): HTMLElement {
  const { label, hint = '', value, type, range, onInput } = options;
  const box = settingsInput(form.doc, { label, type, maxLength: SHORT_BOX_CHARS });
  box.className = JOBS_CLASS.shortInput;
  if (range) setAttributes(box, { min: range[0], max: range[1] });

  box.value = value;
  listen(form, box, onInput);
  return settingsField(form.doc, { label, hint, control: box });
}

export function choiceField<Value extends string>(form: FormContext, options: ChoiceOptions<Value>): HTMLElement {
  const { label, hint = '', value, labels, pick } = options;
  const offered = options.offered ?? (Object.keys(labels) as Value[]);
  return settingsChoice(form.doc, {
    ...{ label, hint, value, shown: labels[value] },
    rows: () =>
      offered.map((choice): MenuRow => ({
        ...{ kind: 'item', label: labels[choice], value: choice, on: choice === value },
        pick: () => pick(choice),
      })),
  });
}

export function toggleField(
  form: FormContext,
  options: { label: string; hint: string; isOn: boolean; onToggle: () => void },
): HTMLElement {
  return settingsToggle(form.doc, { ...options, signal: form.signal });
}

export function section(doc: Document, title: string, children: readonly (HTMLElement | null | false)[]): HTMLElement {
  return createElement(doc, 'section', {
    className: JOBS_CLASS.section,
    children: [createElement(doc, 'h4', { className: JOBS_CLASS.sectionTitle, text: title }), ...children],
  });
}

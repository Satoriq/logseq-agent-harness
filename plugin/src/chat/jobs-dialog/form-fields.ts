import { JOB_LIMIT } from '../../../../core/src/contracts/scheduled-jobs.ts';
import type { DailyRunLimit } from '../../../../core/src/contracts/scheduled-jobs.ts';
import { createElement, setAttributes } from '../../shared/dom/element.ts';
import type { MenuRow } from '../../shared/popup-menu/index.ts';
import { settingsChoice, settingsField, settingsInput, settingsToggle, stackedField } from '../settings-field.ts';
import type { JobDraft } from './job-draft.ts';
import { JOB_FORM_TEXT, JOBS_CLASS } from './jobs-dialog-constants.ts';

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

/** All that a choice or a switch needs, so they also fit outside the form of a job. */
export type FieldContext = Pick<FormContext, 'doc' | 'signal'>;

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
  { signal }: FieldContext,
  box: HTMLInputElement | HTMLTextAreaElement,
  onInput: (value: string) => void,
): void {
  box.addEventListener('input', () => onInput(box.value), { signal });
}

/** A line of text over the whole width. */
export function textField(form: FieldContext, options: BoxOptions): HTMLElement {
  const { label, hint, value, maxLength, placeholder, onInput } = options;
  const box = settingsInput(form.doc, { label, maxLength, type: 'text', ...(placeholder ? { placeholder } : {}) });
  box.value = value;
  listen(form, box, onInput);
  return stackedField(form.doc, { label, control: box, ...(hint ? { hint } : {}) });
}

/** A date, a time or a number, beside its name. */
export function shortField(form: FieldContext, options: ShortBoxOptions): HTMLElement {
  const { label, hint = '', value, type, range, onInput } = options;
  const box = settingsInput(form.doc, { label, type, maxLength: SHORT_BOX_CHARS });
  box.className = JOBS_CLASS.shortInput;
  if (range) setAttributes(box, { min: range[0], max: range[1] });

  box.value = value;
  listen(form, box, onInput);
  return settingsField(form.doc, { label, hint, control: box });
}

export function choiceField<Value extends string>(form: FieldContext, options: ChoiceOptions<Value>): HTMLElement {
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
  form: FieldContext,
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

type DailyLimitOptions = {
  label: string;
  value: DailyRunLimit;
  fallback: number;
  save: (limit: DailyRunLimit) => void;
  autoSave?: boolean;
};

/** Drafts follow each keystroke. A task setting goes to the Orchestrator only when the number is committed. */
export function dailyLimitField(
  { doc, signal }: FieldContext,
  { label, value, fallback, save, autoSave = false }: DailyLimitOptions,
): HTMLElement {
  const box = settingsInput(doc, { label, type: 'number', maxLength: SHORT_BOX_CHARS });
  setAttributes(box, { min: 1, max: JOB_LIMIT.runsPerDay });
  box.required = true;
  box.disabled = value === 'unlimited';
  box.value = value === 'unlimited' ? '' : String(value);
  const check = createElement(doc, 'input', { attributes: { type: 'checkbox' } });
  check.checked = box.disabled;
  const option = createElement(doc, 'label', {
    children: [check, createElement(doc, 'span', { text: JOB_FORM_TEXT.unlimited })],
  });
  check.addEventListener(
    'change',
    () => {
      box.disabled = check.checked;
      if (!box.disabled && !box.validity.valid) box.value = String(fallback);

      save(check.checked ? 'unlimited' : Number(box.value));
    },
    { signal },
  );

  if (autoSave) {
    // A blur would save the number and replace this checkbox before the click arrives.
    option.addEventListener(
      'mousedown',
      (event) => {
        if (doc.activeElement === box) event.preventDefault();
      },
      { signal },
    );

    const commit = (): void => {
      if (check.checked) return;
      if (box.reportValidity()) save(box.valueAsNumber);
      else box.value = String(value);
    };

    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Enter') box.blur();
    };

    box.addEventListener('change', commit, { signal });
    box.addEventListener('keydown', onKey, { signal });
  } else {
    listen({ doc, signal }, box, (text) => save(Number(text)));
  }

  const control = createElement(doc, 'div', { className: JOBS_CLASS.dailyLimit, children: [box, option] });
  return settingsField(doc, { label, hint: JOB_FORM_TEXT.maxPerDayHint, control });
}

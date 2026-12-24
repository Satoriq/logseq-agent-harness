import { createStatusLine } from '../../shared/dom/status-line.ts';
import { choiceField, toggleField } from './form-fields.ts';
import type { FormContext } from './form-fields.ts';
import { ALLOW_CHOICE, ALLOW_RULES, JOB_FORM_TEXT } from './jobs-dialog-constants.ts';

/** The part of the form about what a job may do, with rules of its own for each kind of change. */
export function allowFields(form: FormContext, canSearchWeb: boolean): (HTMLElement | false)[] {
  const { doc, draft, change } = form;
  const { permission, allow, web } = draft;
  const mayChange = permission === 'change';
  const changesUnasked = mayChange && ALLOW_RULES.some(({ kind }) => allow[kind]);
  return [
    toggleField(form, {
      ...{ label: JOB_FORM_TEXT.permission, hint: JOB_FORM_TEXT.permissionHint, isOn: mayChange },
      onToggle: () => change({ permission: mayChange ? 'read' : 'change' }),
    }),
    ...(mayChange ? ruleFields(form) : []),
    canSearchWeb &&
      toggleField(form, {
        ...{ label: JOB_FORM_TEXT.web, hint: JOB_FORM_TEXT.webHint, isOn: web },
        onToggle: () => change({ web: !web }),
      }),
    canSearchWeb && web && changesUnasked && createStatusLine(doc, JOB_FORM_TEXT.webWithChanges, 'bad'),
  ];
}

function ruleFields(form: FormContext): HTMLElement[] {
  const { allow } = form.draft;
  return ALLOW_RULES.map(({ kind, label, hint }) =>
    choiceField(form, {
      ...{ label, hint, value: allow[kind] ? 'allow' : 'ask', labels: ALLOW_CHOICE },
      pick: (choice) => form.change({ allow: { ...allow, [kind]: choice === 'allow' } }),
    }),
  );
}

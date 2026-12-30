import type { ToolAutoApprove } from '../../../../core/src/contracts/tool.ts';
import { createStatusLine } from '../../shared/dom/status-line.ts';
import { choiceField, toggleField } from './form-fields.ts';
import type { FieldContext, FormContext } from './form-fields.ts';
import { ALLOW_CHOICE, ALLOW_RULES, JOB_FORM_TEXT } from './jobs-dialog-constants.ts';

/** The part of the form about what a job may do, with rules of its own for each kind of change. */
export function allowFields(form: FormContext, canSearchWeb: boolean): (HTMLElement | false)[] {
  const { doc, draft, change } = form;
  const { permission, allow, web } = draft;
  const mayChange = permission === 'change';
  return [
    toggleField(form, {
      ...{ label: JOB_FORM_TEXT.permission, hint: JOB_FORM_TEXT.permissionHint, isOn: mayChange },
      onToggle: () => change({ permission: mayChange ? 'read' : 'change' }),
    }),
    ...(mayChange ? allowRuleFields(form, allow, (changed) => change({ allow: changed })) : []),
    canSearchWeb &&
      toggleField(form, {
        ...{ label: JOB_FORM_TEXT.web, hint: JOB_FORM_TEXT.webHint, isOn: web },
        onToggle: () => change({ web: !web }),
      }),
    canSearchWeb &&
      web &&
      mayChange &&
      changesUnasked(allow) &&
      createStatusLine(doc, JOB_FORM_TEXT.webWithChanges, 'bad'),
  ];
}

/** Whether something may change without a card. */
export function changesUnasked(allow: ToolAutoApprove): boolean {
  return ALLOW_RULES.some(({ kind }) => allow[kind]);
}

export function allowRuleFields(
  context: FieldContext,
  allow: ToolAutoApprove,
  pick: (allow: ToolAutoApprove) => void,
): HTMLElement[] {
  return ALLOW_RULES.map(({ kind, label, hint }) =>
    choiceField(context, {
      ...{ label, hint, value: allow[kind] ? 'allow' : 'ask', labels: ALLOW_CHOICE },
      pick: (choice) => pick({ ...allow, [kind]: choice === 'allow' }),
    }),
  );
}

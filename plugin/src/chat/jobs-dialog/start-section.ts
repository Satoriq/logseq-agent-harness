import { JOB_LIMIT } from '../../../../core/src/contracts/scheduled-jobs.ts';
import { nextRunTimes } from '../../../../core/src/jobs/job-schedule.ts';
import { describeStart, parseJobSettings } from '../../../../core/src/jobs/job-settings.ts';
import { conditionProblem } from '../../../../core/src/jobs/condition/index.ts';
import { MAX_TRIGGER_NAME_CHARS } from '../../../../core/src/jobs/trigger-constants.ts';
import { parseTriggerRule, startsAgainWithEachChange } from '../../../../core/src/jobs/trigger-rule.ts';
import type { TriggerRule } from '../../../../core/src/jobs/trigger-rule.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement } from '../../shared/dom/element.ts';
import type { StatusMessage } from '../../shared/dom/status-line.ts';
import { settingsField } from '../settings-field.ts';
import { codeFields, wordsField } from './condition-section.ts';
import type { ConditionTools } from './condition-section.ts';
import { choiceField, shortField, textField } from './form-fields.ts';
import type { FormContext } from './form-fields.ts';
import { fitPlace, startOf } from './job-draft.ts';
import type { JobDraft } from './job-draft.ts';
import {
  JOB_FORM_TEXT,
  JOBS_CLASS,
  RULE_CHOICE,
  SHOWN_RUN_TIMES,
  START_CHOICE,
  TASK_STATUSES,
  UNIT_CHOICE,
  WEEK,
} from './jobs-dialog-constants.ts';
import { momentText } from './time-text.ts';

/** The part of the form about when a job starts. */

const LAST_MONTH_DAY = 31;
const EMPTY_RULE: Readonly<Record<TriggerRule['on'], TriggerRule>> = {
  tag: { on: 'tag', tag: '' },
  status: { on: 'status', status: 'Done' },
  page: { on: 'page', page: '' },
  journal: { on: 'journal' },
  assigned: { on: 'assigned', to: '' },
  code: { on: 'code', per: 'note', code: '', about: '' },
};

/** The start in one sentence, and when it runs next. The same words appear in the list and in Logseq. */
export function startMessage(draft: JobDraft, now: number): StatusMessage {
  const start = startOf(draft);
  const formatTime = (moment: number): string => momentText(moment, now);

  if (start.on === 'change') {
    return parseTriggerRule(start.rule)
      ? { text: describeStart(start, formatTime), tone: 'good' }
      : { text: missingText(start.rule), tone: 'bad' };
  }

  if (!isComplete(draft)) return { text: JOB_FORM_TEXT.startMissing, tone: 'bad' };

  const times = nextRunTimes(start, { now, count: SHOWN_RUN_TIMES }).map(formatTime);
  if (times.length === 0) return { text: JOB_FORM_TEXT.noTimes, tone: 'bad' };

  return { text: `${describeStart(start, formatTime)} ${JOB_FORM_TEXT.nextTimes(times)}`, tone: 'good' };
}

function missingText(rule: TriggerRule): string {
  const problem = rule.on === 'code' && rule.code.trim() !== '' ? conditionProblem(rule.code) : null;
  return problem ?? JOB_FORM_TEXT.ruleMissing;
}

/** Whether the start would be accepted, whatever is still missing elsewhere in the form. */
function isComplete(draft: JobDraft): boolean {
  try {
    const [name, model] = ['name', { provider: 'provider', model: 'model' }];
    parseJobSettings({
      ...{ ...draft, name, model, instructions: name, maxPerDay: 1, source: { from: 'nothing' }, place: 'chat' },
      start: startOf(draft),
    });
    return true;
  } catch {
    return false;
  }
}

export function startFields(form: FormContext, condition: ConditionTools): HTMLElement[] {
  const { draft, change } = form;
  return [
    choiceField(form, {
      ...{ label: JOB_FORM_TEXT.start, value: draft.startOn, labels: START_CHOICE },
      pick: (startOn) => change({ startOn, ...fitPlace({ ...draft, startOn }) }),
    }),
    ...(draft.startOn === 'change' ? ruleFields(form, condition) : timeFields(form)),
  ];
}

function timeFields(form: FormContext): HTMLElement[] {
  const { draft, change, typed } = form;

  if (draft.startOn === 'once') {
    const { date } = draft;
    return [
      shortField(form, {
        ...{ label: JOB_FORM_TEXT.date, type: 'date', value: date },
        onInput: (value) => typed({ date: value }),
      }),
      clockField(form),
    ];
  }

  const unit = choiceField(form, {
    ...{ label: JOB_FORM_TEXT.repeat, value: draft.unit, labels: UNIT_CHOICE },
    pick: (value) => change({ unit: value }),
  });
  return [unit, ...repeatFields(form)];
}

function clockField(form: FormContext): HTMLElement {
  return shortField(form, {
    ...{ label: JOB_FORM_TEXT.time, type: 'time', value: form.draft.time },
    onInput: (time) => form.typed({ time }),
  });
}

function repeatFields(form: FormContext): HTMLElement[] {
  const { draft, typed } = form;

  if (draft.unit === 'hours') {
    return [
      shortField(form, {
        ...{ label: JOB_FORM_TEXT.hours, type: 'number', value: String(draft.hours), range: [1, JOB_LIMIT.everyHours] },
        onInput: (value) => typed({ hours: Number(value) }),
      }),
    ];
  }

  if (draft.unit === 'months') {
    return [
      shortField(form, {
        ...{ label: JOB_FORM_TEXT.monthDay, hint: JOB_FORM_TEXT.monthDayHint, type: 'number' },
        ...{ value: String(draft.monthDay), range: [1, LAST_MONTH_DAY] },
        onInput: (value) => typed({ monthDay: Number(value) }),
      }),
      clockField(form),
    ];
  }

  return [
    settingsField(form.doc, { label: JOB_FORM_TEXT.days, hint: '', control: dayButtons(form) }),
    clockField(form),
    shortField(form, {
      ...{ label: JOB_FORM_TEXT.weeks, hint: JOB_FORM_TEXT.weeksHint, type: 'number' },
      ...{ value: String(draft.weeks), range: [1, JOB_LIMIT.everyWeeks] },
      onInput: (value) => typed({ weeks: Number(value) }),
    }),
  ];
}

function dayButtons({ doc, draft: { days }, change, signal }: FormContext): HTMLElement {
  return createElement(doc, 'div', {
    className: JOBS_CLASS.days,
    children: WEEK.map(({ day, short, name }) => {
      const isOn = days.includes(day);
      const button = createButton(doc, {
        ...{ className: JOBS_CLASS.day, title: name, content: [doc.createTextNode(short)], pressed: isOn, signal },
        onClick: () => change({ days: isOn ? days.filter((other) => other !== day) : [...days, day] }),
      });
      button.ariaLabel = name;
      return button;
    }),
  });
}

function ruleFields(form: FormContext, condition: ConditionTools): HTMLElement[] {
  const { draft, change } = form;
  const { rule } = draft;
  const kind = choiceField(form, {
    ...{ label: JOB_FORM_TEXT.rule, value: rule.on, labels: RULE_CHOICE },
    pick: (on) => change({ rule: on === rule.on ? rule : EMPTY_RULE[on] }),
  });
  if (rule.on === 'code') return [wordsField(form, condition), kind, ...codeFields(form, { rule, tools: condition })];

  return [wordsField(form, condition), kind, ...ruleDetails(form), waitField(form)];
}

function waitField(form: FormContext): HTMLElement {
  const { rule, waitMinutes } = form.draft;
  return shortField(form, {
    ...{ label: JOB_FORM_TEXT.wait, type: 'number', value: String(waitMinutes), range: [0, JOB_LIMIT.waitMinutes] },
    hint: startsAgainWithEachChange(rule) ? JOB_FORM_TEXT.waitEachChange : JOB_FORM_TEXT.waitOnce,
    onInput: (value) => form.typed({ waitMinutes: Number(value) }),
  });
}

function ruleDetails(form: FormContext): HTMLElement[] {
  const { rule } = form.draft;

  switch (rule.on) {
    case 'tag':
      return [nameField(form, { label: JOB_FORM_TEXT.tag, value: rule.tag, ruleOf: (tag) => ({ on: 'tag', tag }) })];
    case 'page':
      return [
        nameField(form, { label: JOB_FORM_TEXT.page, value: rule.page, ruleOf: (page) => ({ on: 'page', page }) }),
      ];
    case 'assigned':
      return [
        nameField(form, { label: JOB_FORM_TEXT.assignee, value: rule.to, ruleOf: (to) => ({ on: 'assigned', to }) }),
      ];
    case 'status':
      return statusFields(form, rule);
    case 'journal':
    case 'code':
      return [];
  }
}

type NameField = { label: string; value: string; ruleOf: (name: string) => TriggerRule };

function nameField(form: FormContext, { label, value, ruleOf }: NameField): HTMLElement {
  const onInput = (name: string): void => form.typed({ rule: ruleOf(name) });
  return textField(form, { label, value, maxLength: MAX_TRIGGER_NAME_CHARS, onInput });
}

function statusFields(form: FormContext, rule: Extract<TriggerRule, { on: 'status' }>): HTMLElement[] {
  // The user can have statuses of their own, which only their words can name.
  const statuses = [...new Set<string>([...TASK_STATUSES, rule.status])];
  return [
    choiceField(form, {
      ...{ label: JOB_FORM_TEXT.status, value: rule.status },
      labels: Object.fromEntries(statuses.map((status) => [status, status])),
      pick: (status) => form.change({ rule: withStatus(form.draft.rule, status) }),
    }),
    textField(form, {
      ...{ label: JOB_FORM_TEXT.taskTag, placeholder: JOB_FORM_TEXT.taskTagPlaceholder },
      ...{ value: rule.tag ?? '', maxLength: MAX_TRIGGER_NAME_CHARS },
      onInput: (tag) => form.typed({ rule: withTag(form.draft.rule, tag) }),
    }),
  ];
}

function withStatus(rule: TriggerRule, status: string): TriggerRule {
  return rule.on === 'status' ? { ...rule, status } : { on: 'status', status };
}

function withTag(rule: TriggerRule, tag: string): TriggerRule {
  if (rule.on !== 'status') return rule;

  return { on: 'status', status: rule.status, ...(tag.trim() === '' ? {} : { tag }) };
}

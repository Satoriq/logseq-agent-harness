import { JOB_LIMIT } from '../../../../core/src/contracts/scheduled-jobs.ts';
import { nextRunTimes } from '../../../../core/src/jobs/job-schedule.ts';
import { describeStart, parseJobStart } from '../../../../core/src/jobs/job-settings.ts';
import { conditionProblem } from '../../../../core/src/jobs/condition/index.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement } from '../../shared/dom/element.ts';
import type { StatusMessage } from '../../shared/dom/status-line.ts';
import { settingsField } from '../settings-field.ts';
import { conditionFields } from './condition-section.ts';
import type { ConditionTools } from './condition-section.ts';
import { choiceField, shortField } from './form-fields.ts';
import type { FormContext } from './form-fields.ts';
import { EMPTY_RULE, fitPlace, lacksCode, startOf } from './job-draft.ts';
import type { JobDraft } from './job-draft.ts';
import {
  JOB_FORM_TEXT,
  JOBS_CLASS,
  SHOWN_RUN_TIMES,
  START_CHOICE,
  UNIT_CHOICE,
  WEEK,
} from './jobs-dialog-constants.ts';
import { momentText } from './time-text.ts';

/** The part of the form about when a job starts. */

const LAST_MONTH_DAY = 31;

/** Show the actual rule until the user applies a revision. Saving with unapplied words is blocked. */
export function startMessage(draft: JobDraft, now: number): StatusMessage {
  if (lacksCode(draft)) return { text: JOB_FORM_TEXT.startUnsaid, tone: 'neutral' };

  const start = startOf(draft);
  const formatTime = (moment: number): string => momentText(moment, now);

  if (start.on === 'change') {
    const { rule } = start;
    const text = describeStart(start, formatTime);
    if (rule.on !== 'code') return { text, tone: 'good' };

    const problem = conditionProblem(rule.code);
    if (problem) return { text: problem, tone: 'bad' };

    return { text: rule.about ? JOB_FORM_TEXT.summary(rule.per, text) : text, tone: 'good' };
  }

  try {
    parseJobStart(start);
  } catch {
    return { text: JOB_FORM_TEXT.startMissing, tone: 'bad' };
  }

  const times = nextRunTimes(start, { now, count: SHOWN_RUN_TIMES }).map(formatTime);
  if (times.length === 0) return { text: JOB_FORM_TEXT.noTimes, tone: 'bad' };

  return { text: `${describeStart(start, formatTime)} ${JOB_FORM_TEXT.nextTimes(times)}`, tone: 'good' };
}

export function startFields(form: FormContext, condition: ConditionTools, summary: HTMLElement): HTMLElement[] {
  const { draft, change, doc, signal } = form;
  const { startOn, rule } = draft;
  const labels = rule.on === 'code' ? START_CHOICE : { ...START_CHOICE, change: JOB_FORM_TEXT.savedRule };
  const picker = choiceField(form, {
    ...{ label: JOB_FORM_TEXT.start, value: startOn, labels },
    pick: (on) =>
      change({
        startOn: on,
        ...fitPlace({ startOn: on, place: draft.place }),
        ...(startOn === 'repeat' && on !== 'repeat' ? { onlyAfterChanges: false } : {}),
      }),
  });
  if (startOn !== 'change') return [picker, ...timeFields(form), summary];
  if (rule.on === 'code') return [picker, summary, ...conditionFields(form, condition)];

  // Fixed rules have their own timing and history. Never translate one just because the form opened.
  const replace = createButton(doc, {
    className: JOBS_CLASS.secondaryButton,
    label: JOB_FORM_TEXT.replaceRule,
    signal,
    onClick: () => change({ rule: EMPTY_RULE, waitMinutes: 0 }),
  });
  return [picker, summary, replace];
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

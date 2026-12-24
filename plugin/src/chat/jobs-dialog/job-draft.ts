import type { ModelChoice } from '../../../../core/src/contracts/bridge-settings.ts';
import type { Effort } from '../../../../core/src/contracts/provider.ts';
import type {
  JobSettings,
  JobSource,
  JobStart,
  RepeatRule,
  ScheduledJob,
} from '../../../../core/src/contracts/scheduled-jobs.ts';
import { parseJobSettings } from '../../../../core/src/jobs/job-settings.ts';
import type { TriggerRule } from '../../../../core/src/jobs/trigger-rule.ts';
import type { ModelInfo } from '../../contracts/plugin-contracts.ts';
import { ASK_FOR_ALL, WORK_DAYS } from './jobs-dialog-constants.ts';

/** What the form of a job holds while it is filled in. Every way to start keeps its values when another is chosen. */
export type JobDraft = Pick<
  JobSettings,
  | 'name'
  | 'instructions'
  | 'effort'
  | 'project'
  | 'permission'
  | 'allow'
  | 'web'
  | 'place'
  | 'runsMissed'
  | 'onlyAfterChanges'
  | 'maxPerDay'
> & {
  startOn: JobStart['on'];
  /** Local date and time as the browser's own boxes write them. */
  date: string;
  time: string;
  unit: RepeatRule['unit'];
  hours: number;
  weeks: number;
  days: readonly number[];
  monthDay: number;
  /** Can still miss a name, such as the tag. */
  rule: TriggerRule;
  /** Minutes to wait after the change. 0 leaves it to the Bridge. */
  waitMinutes: number;
  /** The user's own sentence for the rule. */
  words: string;
  model: ModelChoice | null;
  sourceFrom: JobSource['from'];
  sourcePage: string;
};

const MORNING = '08:00';
const DEFAULT_RUNS_PER_DAY = 10;
const CLOCK_DIGITS = 2;

function twoDigits(value: number): string {
  return String(value).padStart(CLOCK_DIGITS, '0');
}

function dateText(date: Date): string {
  return `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`;
}

function tomorrow(now: number): string {
  const date = new Date(now);
  return dateText(new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1));
}

export function newDraft(now: number): JobDraft {
  return {
    ...{ name: '', instructions: '', startOn: 'repeat', date: tomorrow(now), time: MORNING },
    ...{ unit: 'weeks', hours: 2, weeks: 1, days: WORK_DAYS, monthDay: 1 },
    ...{ rule: { on: 'tag', tag: '' }, words: '', waitMinutes: 0, model: null, effort: 'auto' },
    ...{ sourceFrom: 'nothing', sourcePage: '', project: null, permission: 'read', web: false, place: 'task' },
    allow: ASK_FOR_ALL,
    ...{ runsMissed: true, onlyAfterChanges: false, maxPerDay: DEFAULT_RUNS_PER_DAY },
  };
}

function repeatParts(repeat: RepeatRule): Partial<JobDraft> {
  if (repeat.unit === 'hours') return { unit: 'hours', hours: repeat.every };
  if (repeat.unit === 'months') return { unit: 'months', monthDay: repeat.day, time: repeat.time };

  return { unit: 'weeks', weeks: repeat.every, days: repeat.days, time: repeat.time };
}

function startParts(start: JobStart): Partial<JobDraft> {
  if (start.on === 'change') return { startOn: 'change', rule: start.rule, waitMinutes: start.waitMinutes ?? 0 };
  if (start.on === 'repeat') return { startOn: 'repeat', ...repeatParts(start.repeat) };

  const moment = new Date(start.at);
  const time = `${twoDigits(moment.getHours())}:${twoDigits(moment.getMinutes())}`;
  return { startOn: 'once', date: dateText(moment), time };
}

/** The settings of a job that exists, for changing them or for a copy. */
export function draftOf(job: ScheduledJob, now: number): JobDraft {
  const { start, source, name, instructions, effort, project, permission, allow, web, place } = job;
  const { runsMissed, onlyAfterChanges, maxPerDay, model } = job;
  return {
    ...newDraft(now),
    ...{ name, instructions, effort, project, permission, allow, web, place },
    ...{ runsMissed, onlyAfterChanges, maxPerDay, model },
    ...{ sourceFrom: source.from, sourcePage: source.from === 'page' ? source.title : '' },
    ...startParts(start),
  };
}

function repeatOf({ unit, hours, weeks, days, monthDay, time }: JobDraft): RepeatRule {
  if (unit === 'hours') return { unit, every: hours };
  if (unit === 'months') return { unit, day: monthDay, time };

  return { unit, every: weeks, days: [...days], time };
}

/** A condition names its own wait, with the clock. */
function changeStartOf({ rule, waitMinutes }: JobDraft): JobStart {
  const hasWait = waitMinutes !== 0 && rule.on !== 'code';
  return { on: 'change', rule, ...(hasWait ? { waitMinutes } : {}) };
}

export function startOf(draft: JobDraft): JobStart {
  if (draft.startOn === 'change') return changeStartOf(draft);
  if (draft.startOn === 'repeat') return { on: 'repeat', repeat: repeatOf(draft) };

  return { on: 'once', at: new Date(`${draft.date}T${draft.time}`).getTime() };
}

/** The same check as in the Bridge. Throws JobSettingsError, whose message says what to correct. */
export function settingsOf(draft: JobDraft): JobSettings {
  const { sourceFrom, sourcePage } = draft;
  return parseJobSettings({
    ...draft,
    start: startOf(draft),
    source: sourceFrom === 'page' ? { from: sourceFrom, title: sourcePage } : { from: sourceFrom },
  });
}

/** An answer can only go under the note that started a job if a note did. */
export function fitPlace({ startOn, place }: Pick<JobDraft, 'startOn' | 'place'>): Pick<JobDraft, 'place'> {
  return { place: startOn !== 'change' && place === 'note' ? 'task' : place };
}

/** The effort if the model has it, else the model's first one. */
export function fitEffort(effort: Effort, model: ModelInfo | undefined): Effort {
  const efforts = model?.efforts ?? [];
  return efforts.includes(effort) ? effort : (efforts[0] ?? 'auto');
}

import type { ModelChoice } from '../contracts/orchestrator-settings.ts';
import { JOB_CHECK_SECONDS, JOB_LIMIT, JOB_PERMISSIONS, JOB_PLACES } from '../contracts/scheduled-jobs.ts';
import type { DailyRunLimit, JobSettings, JobSource, JobStart, RepeatRule } from '../contracts/scheduled-jobs.ts';
import type { TaskJobRules } from '../contracts/task-jobs.ts';
import { isRecord, isUuid } from '../shared/guards.ts';
import { MAX_PAGE_TITLE_CHARS } from '../shared/text-limits.ts';
import { JOB_PROBLEM, JOB_TEXT } from './job-constants.ts';
import { describeTrigger, parseTriggerRule, startsAgainWithEachChange } from './trigger-rule.ts';

/** Checks a job that came over HTTP, and says a job's start in words. */

type Raw = Readonly<Record<string, unknown>>;

const CLOCK_TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/u;
const LAST_WEEKDAY = 6;
const LAST_MONTH_DAY = 31;
const MAX_MODEL_CHARS = 200;

/** Its message is for the user. */
export class JobSettingsError extends Error {}

function refuse(problem: string): never {
  throw new JobSettingsError(problem);
}

function textFrom(value: unknown, maximum: number, problem: string): string {
  const text = typeof value === 'string' ? value.trim() : '';
  return text === '' || text.length > maximum ? refuse(problem) : text;
}

function dailyLimit(value: unknown): DailyRunLimit {
  return value === 'unlimited' ? value : numberFrom(value, [1, JOB_LIMIT.runsPerDay], JOB_PROBLEM.maxPerDay);
}

function numberFrom(value: unknown, [least, most]: readonly [number, number], problem: string): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= least && value <= most
    ? value
    : refuse(problem);
}

function oneOf<Value extends string>(value: unknown, allowed: readonly Value[]): Value {
  return allowed.find((candidate) => candidate === value) ?? refuse(JOB_PROBLEM.settings);
}

function flagFrom(value: unknown): boolean {
  return typeof value === 'boolean' ? value : refuse(JOB_PROBLEM.settings);
}

function timeFrom(value: unknown): string {
  return typeof value === 'string' && CLOCK_TIME.test(value) ? value : refuse(JOB_PROBLEM.time);
}

function daysFrom(value: unknown): number[] {
  if (!Array.isArray(value) || value.length === 0) return refuse(JOB_PROBLEM.days);

  return [...new Set(value.map((day) => numberFrom(day, [0, LAST_WEEKDAY], JOB_PROBLEM.days)))];
}

function repeatFrom(value: unknown): RepeatRule {
  if (!isRecord(value)) return refuse(JOB_PROBLEM.start);

  const { unit, every, days, day, time } = value;
  if (unit === 'hours') return { unit, every: numberFrom(every, [1, JOB_LIMIT.everyHours], JOB_PROBLEM.start) };

  if (unit === 'weeks') {
    const weeks = numberFrom(every, [1, JOB_LIMIT.everyWeeks], JOB_PROBLEM.start);
    return { unit, every: weeks, days: daysFrom(days), time: timeFrom(time) };
  }

  if (unit !== 'months') return refuse(JOB_PROBLEM.start);

  return { unit, day: numberFrom(day, [1, LAST_MONTH_DAY], JOB_PROBLEM.start), time: timeFrom(time) };
}

export function parseJobStart(value: unknown): JobStart {
  if (!isRecord(value)) return refuse(JOB_PROBLEM.start);
  if (value['on'] === 'repeat') return { on: 'repeat', repeat: repeatFrom(value['repeat']) };

  if (value['on'] === 'once') {
    return { on: 'once', at: numberFrom(value['at'], [0, Number.MAX_SAFE_INTEGER], JOB_PROBLEM.time) };
  }

  const rule = value['on'] === 'change' ? parseTriggerRule(value['rule']) : null;
  return rule ? { on: 'change', rule, ...waitFrom(value['waitMinutes']) } : refuse(JOB_PROBLEM.start);
}

function waitFrom(value: unknown): { waitMinutes?: number } {
  if (value === undefined) return {};

  return { waitMinutes: numberFrom(value, [1, JOB_LIMIT.waitMinutes], JOB_PROBLEM.wait) };
}

function allowFrom(value: unknown): JobSettings['allow'] {
  if (!isRecord(value)) return refuse(JOB_PROBLEM.settings);

  return {
    writes: flagFrom(value['writes']),
    edits: flagFrom(value['edits']),
    deletes: flagFrom(value['deletes']),
  };
}

function modelFrom(value: unknown): ModelChoice {
  if (!isRecord(value)) return refuse(JOB_PROBLEM.model);

  const { provider, model } = value;
  return {
    provider: textFrom(provider, MAX_MODEL_CHARS, JOB_PROBLEM.model),
    model: textFrom(model, MAX_MODEL_CHARS, JOB_PROBLEM.model),
  };
}

function effortFrom(value: unknown): JobSettings['effort'] {
  return textFrom(value, MAX_MODEL_CHARS, JOB_PROBLEM.model) as JobSettings['effort'];
}

function sourceFrom(value: unknown): JobSource {
  const from = oneOf(isRecord(value) ? value['from'] : undefined, ['nothing', 'journal', 'page']);
  if (from !== 'page') return { from };

  return { from, title: textFrom((value as Raw)['title'], MAX_PAGE_TITLE_CHARS, JOB_PROBLEM.page) };
}

function projectFrom(value: unknown): string | null {
  if (value === null) return null;

  return typeof value === 'string' && isUuid(value) ? value.toLowerCase() : refuse(JOB_PROBLEM.settings);
}

/** Throws JobSettingsError with what to correct. The effort is checked with the model, when the job is saved. */
export function parseJobSettings(value: unknown): JobSettings {
  if (!isRecord(value)) return refuse(JOB_PROBLEM.settings);

  const interval = value['checkEverySeconds'];
  const checkEverySeconds = JOB_CHECK_SECONDS.find((seconds) => seconds === interval);
  if (interval !== undefined && !checkEverySeconds) return refuse('Choose a check interval from the list.');

  const start = parseJobStart(value['start']);
  const place = oneOf(value['place'], JOB_PLACES);
  if (place === 'note' && start.on !== 'change') return refuse(JOB_PROBLEM.place);

  return {
    name: textFrom(value['name'], JOB_LIMIT.nameChars, JOB_PROBLEM.name),
    instructions: textFrom(value['instructions'], JOB_LIMIT.instructionChars, JOB_PROBLEM.instructions),
    start,
    ...(checkEverySeconds ? { checkEverySeconds } : {}),
    model: modelFrom(value['model']),
    effort: effortFrom(value['effort']),
    source: sourceFrom(value['source']),
    project: projectFrom(value['project']),
    permission: oneOf(value['permission'], JOB_PERMISSIONS),
    allow: allowFrom(value['allow']),
    web: flagFrom(value['web']),
    place,
    runsMissed: flagFrom(value['runsMissed']),
    onlyAfterChanges: flagFrom(value['onlyAfterChanges']),
    maxPerDay: dailyLimit(value['maxPerDay']),
  };
}

/** The rules for the user's own tasks with the tag. Throws JobSettingsError with what to correct. */
export function parseTaskJobRules(value: unknown): TaskJobRules {
  if (!isRecord(value)) return refuse(JOB_PROBLEM.settings);

  const { allow, web, model, maxPerDay, savesResult } = value;
  return {
    allow: allowFrom(allow),
    web: flagFrom(web),
    model: model === null ? null : { ...modelFrom(model), effort: effortFrom((model as Raw | undefined)?.['effort']) },
    maxPerDay: dailyLimit(maxPerDay),
    savesResult: flagFrom(savesResult),
  };
}

function describeRepeat(rule: RepeatRule): string {
  if (rule.unit === 'hours') return JOB_TEXT.hours(rule.every);
  if (rule.unit === 'weeks') return JOB_TEXT.weeks(rule.every, rule.days, rule.time);

  return JOB_TEXT.months(rule.day, rule.time);
}

function describeChange({ rule, waitMinutes }: Extract<JobStart, { on: 'change' }>): string {
  const sentence = describeTrigger(rule);
  return waitMinutes === undefined
    ? sentence
    : `${sentence} ${JOB_TEXT.wait(waitMinutes, startsAgainWithEachChange(rule))}`;
}

/** `formatTime` writes a moment in the user's own way. */
export function describeStart(start: JobStart, formatTime: (moment: number) => string): string {
  if (start.on === 'change') return describeChange(start);

  return start.on === 'once' ? JOB_TEXT.once(formatTime(start.at)) : describeRepeat(start.repeat);
}

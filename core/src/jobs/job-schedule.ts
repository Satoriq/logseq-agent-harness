import type { JobStart, RepeatRule } from '../contracts/scheduled-jobs.ts';
import { HOURS_PER_DAY, MINUTES_PER_HOUR, MS_PER_MINUTE } from '../shared/units.ts';

/** When a job runs next, in the local time of this computer. */

const DAYS_PER_WEEK = 7;
const MS_PER_HOUR = MINUTES_PER_HOUR * MS_PER_MINUTE;
const MS_PER_DAY = HOURS_PER_DAY * MS_PER_HOUR;
/** 1 January 1970 was a Thursday, the fourth day of a week that starts on Monday. */
const EPOCH_WEEKDAY = 3;
const MONTHS_TO_TRY = 2;

type ClockTime = { hours: number; minutes: number };

function clockTime(time: string): ClockTime {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  return { hours, minutes };
}

/** The number of the calendar week that a local date is in. */
function weekNumber(date: Date): number {
  const day = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / MS_PER_DAY);
  return Math.floor((day + EPOCH_WEEKDAY) / DAYS_PER_WEEK);
}

function at(date: Date, { hours, minutes }: ClockTime): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), hours, minutes);
}

function nextHour({ every }: { every: number }, after: number, anchor: number): number {
  const step = every * MS_PER_HOUR;
  const passed = Math.max(0, Math.floor((after - anchor) / step));
  return anchor + (passed + 1) * step;
}

function nextWeekday(
  { every, days, time }: Extract<RepeatRule, { unit: 'weeks' }>,
  after: number,
  anchor: number,
): number | null {
  const clock = clockTime(time);
  const start = new Date(after);
  const firstWeek = weekNumber(new Date(anchor));

  for (let offset = 0; offset <= (every + 1) * DAYS_PER_WEEK; offset += 1) {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + offset);
    const isItsWeek = Math.abs(weekNumber(day) - firstWeek) % every === 0;
    const moment = at(day, clock).getTime();
    if (isItsWeek && days.includes(day.getDay()) && moment > after) return moment;
  }

  return null;
}

function nextMonthDay({ day, time }: Extract<RepeatRule, { unit: 'months' }>, after: number): number | null {
  const clock = clockTime(time);
  const start = new Date(after);

  for (let offset = 0; offset < MONTHS_TO_TRY; offset += 1) {
    // Day 0 of the month after is the last day of this one.
    const lastDay = new Date(start.getFullYear(), start.getMonth() + offset + 1, 0);
    const date = new Date(lastDay.getFullYear(), lastDay.getMonth(), Math.min(day, lastDay.getDate()));
    const moment = at(date, clock).getTime();
    if (moment > after) return moment;
  }

  return null;
}

/** `anchor` is when the job was made: every second week counts from it. */
function nextRepeat(rule: RepeatRule, after: number, anchor: number): number | null {
  switch (rule.unit) {
    case 'hours':
      return nextHour(rule, after, anchor);
    case 'weeks':
      return nextWeekday(rule, after, anchor);
    case 'months':
      return nextMonthDay(rule, after);
  }
}

/** The first time after `after`, or null when the clock doesn't start it (any more). */
export function nextRunTime(start: JobStart, after: number, anchor: number): number | null {
  if (start.on === 'once') return start.at > after ? start.at : null;

  return start.on === 'repeat' ? nextRepeat(start.repeat, after, anchor) : null;
}

/** The next `count` times, for the user to check a schedule before saving it. */
export function nextRunTimes(start: JobStart, { now, count }: { now: number; count: number }): number[] {
  const times: number[] = [];
  let after = now;

  while (times.length < count) {
    const runTime = nextRunTime(start, after, now);
    if (runTime === null) break;

    times.push(runTime);
    after = runTime;
  }

  return times;
}

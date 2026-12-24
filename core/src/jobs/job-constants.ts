import { JOB_LIMIT } from '../contracts/scheduled-jobs.ts';
import { plural } from '../shared/text-format.ts';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
const WORK_WEEK = '1,2,3,4,5';
const DAYS_PER_WEEK = 7;

function dayNames(days: readonly number[]): string {
  if (days.length === DAYS_PER_WEEK) return 'day';
  if ([...days].sort((first, second) => first - second).join(',') === WORK_WEEK) return 'weekday';

  // The week starts on Monday, as in Logseq's own calendar.
  return [...days]
    .sort((first, second) => ((first + 6) % DAYS_PER_WEEK) - ((second + 6) % DAYS_PER_WEEK))
    .map((day) => WEEKDAYS[day] ?? '')
    .join(', ');
}

export const JOB_TEXT = {
  once: (when: string) => `Once, ${when}.`,
  hours: (every: number) => (every === 1 ? 'Every hour.' : `Every ${every} hours.`),
  weeks: (every: number, days: readonly number[], time: string) =>
    every === 1 ? `Every ${dayNames(days)} at ${time}.` : `Every ${every} weeks: ${dayNames(days)} at ${time}.`,
  /** After a page or note rule the time counts from the last change, after the others from the moment they hold. */
  wait: (minutes: number, isAfterLastChange: boolean) =>
    `It starts ${minutes} ${plural(minutes, 'minute')} ${isAfterLastChange ? 'after your last change' : 'later'}.`,
  months: (day: number, time: string) => `On day ${day} of every month at ${time}.`,
} as const;

/** What is wrong with a job, for the user to read. */
export const JOB_PROBLEM = {
  settings: 'These job settings are not complete.',
  name: `Give the job a name of at most ${JOB_LIMIT.nameChars} characters.`,
  instructions: `Say what the job should do, in at most ${JOB_LIMIT.instructionChars} characters.`,
  start: 'Choose when the job starts.',
  days: 'Choose at least one day.',
  time: 'Give a time like 08:00.',
  past: 'This time has passed. Choose one in the future.',
  wait: `The wait must be a whole number of minutes, at most ${JOB_LIMIT.waitMinutes}.`,
  model: 'Choose a model.',
  page: 'Name the page that the job should read first.',
  place: 'Only a job that starts from a note can put its answer under that note.',
  maxPerDay: `Runs a day must be a whole number from 1 to ${JOB_LIMIT.runsPerDay}.`,
} as const;

import { journalDayParts, toJournalDay } from '../shared/journal-day.ts';
import { HOURS_PER_DAY, MINUTES_PER_HOUR, MS_PER_MINUTE } from '../shared/units.ts';

/**
 * Weeks go from Monday to Sunday and have ISO numbers. A week belongs to the month of its Thursday, so each one is
 * in exactly one month.
 */

const MS_PER_DAY = HOURS_PER_DAY * MINUTES_PER_HOUR * MS_PER_MINUTE;
const DAYS_PER_WEEK = 7;
const THURSDAY = 3;
const SUNDAY = 6;
const KEY_DIGITS = 2;
/** English, like the rest of the page: the titles are read back. */
const MONTHS = [
  ...['January', 'February', 'March', 'April', 'May', 'June'],
  ...['July', 'August', 'September', 'October', 'November', 'December'],
] as const;
const SHORT_NAME_LENGTH = 3;
const WEEK_TITLE = /^Week (\d{1,2}) of (\d{4}),/u;
const MONTH_TITLE = /^([A-Z][a-z]+) (\d{4})$/u;

export type SummaryLevel = 'week' | 'month';
/** `key` sorts by time: "2026-W51" or "2026-12". */
export type Period = { level: SummaryLevel; key: string; title: string };
export type JournalWeek = { week: Period; month: Period; lastDay: number };

function timeOf(journalDay: number): number {
  const { year, month, day } = journalDayParts(journalDay);
  return Date.UTC(year, month - 1, day);
}

function dayOf(time: number): number {
  const date = new Date(time);
  return toJournalDay({ year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() });
}

function shortDay(time: number): string {
  const date = new Date(time);
  return `${monthName(date).slice(0, SHORT_NAME_LENGTH)} ${date.getUTCDate()}`;
}

function monthName(date: Date): string {
  return MONTHS[date.getUTCMonth()] ?? '';
}

function twoDigits(value: number): string {
  return String(value).padStart(KEY_DIGITS, '0');
}

export function journalWeek(journalDay: number): JournalWeek {
  const time = timeOf(journalDay);
  const monday = time - ((new Date(time).getUTCDay() + SUNDAY) % DAYS_PER_WEEK) * MS_PER_DAY;
  const thursday = new Date(monday + THURSDAY * MS_PER_DAY);
  const sunday = monday + SUNDAY * MS_PER_DAY;
  const year = thursday.getUTCFullYear();
  const number = 1 + Math.floor((thursday.getTime() - Date.UTC(year, 0, 1)) / (DAYS_PER_WEEK * MS_PER_DAY));
  return {
    week: {
      level: 'week',
      key: `${year}-W${twoDigits(number)}`,
      title: `Week ${number} of ${year}, ${shortDay(monday)} – ${shortDay(sunday)}`,
    },
    month: {
      level: 'month',
      key: `${year}-${twoDigits(thursday.getUTCMonth() + 1)}`,
      title: `${monthName(thursday)} ${year}`,
    },
    lastDay: dayOf(sunday),
  };
}

/** The day some weeks earlier. */
export function weeksBefore(journalDay: number, weeks: number): number {
  return dayOf(Math.max(0, timeOf(journalDay) - weeks * DAYS_PER_WEEK * MS_PER_DAY));
}

export function isOver({ lastDay }: JournalWeek, today: number): boolean {
  return lastDay < today;
}

/** The period that a title on the summaries page stands for. Null for any other block. */
export function periodKeyOf(title: string): Pick<Period, 'level' | 'key'> | null {
  const week = WEEK_TITLE.exec(title.trim());
  if (week) return { level: 'week', key: `${week[2]}-W${twoDigits(Number(week[1]))}` };

  const month = MONTH_TITLE.exec(title.trim());
  const number = MONTHS.findIndex((name) => name === month?.[1]) + 1;
  return month && number > 0 ? { level: 'month', key: `${month[2]}-${twoDigits(number)}` } : null;
}

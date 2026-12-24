import { JOBS_LOCALE, TIME_TEXT } from './jobs-dialog-constants.ts';

const CLOCK = new Intl.DateTimeFormat(JOBS_LOCALE, { hour: '2-digit', minute: '2-digit' });
const DAY = new Intl.DateTimeFormat(JOBS_LOCALE, { weekday: 'short', day: 'numeric', month: 'short' });
const DAY_AND_YEAR = new Intl.DateTimeFormat(JOBS_LOCALE, { day: 'numeric', month: 'short', year: 'numeric' });

function dayStart(date: Date, offset: number): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset).getTime();
}

/** A moment as a person says it: "tomorrow at 08:00". */
export function momentText(moment: number, now: number): string {
  const [date, today] = [new Date(moment), new Date(now)];
  const [day, time] = [dayStart(date, 0), CLOCK.format(date)];
  if (day === dayStart(today, 0)) return TIME_TEXT.today(time);
  if (day === dayStart(today, 1)) return TIME_TEXT.tomorrow(time);
  if (day === dayStart(today, -1)) return TIME_TEXT.yesterday(time);

  const dayFormat = date.getFullYear() === today.getFullYear() ? DAY : DAY_AND_YEAR;
  return TIME_TEXT.other(dayFormat.format(date), time);
}

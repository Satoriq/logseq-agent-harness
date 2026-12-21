export const MAX_CRON_CHARS = 120;
export const BUSY_RETRY_MS = 15_000;

type CronField = { min: number; max: number; read: (date: Date) => number };

/** Cron allows both 0 and 7 for Sunday; `Date` only knows 0. */
export const CRON_SUNDAY = 7;

/** In the order cron writes them: minute, hour, day of the month, month and weekday. */
export const CRON_FIELDS: readonly CronField[] = [
  { min: 0, max: 59, read: (date) => date.getMinutes() },
  { min: 0, max: 23, read: (date) => date.getHours() },
  { min: 1, max: 31, read: (date) => date.getDate() },
  { min: 1, max: 12, read: (date) => date.getMonth() + 1 },
  { min: 0, max: CRON_SUNDAY, read: (date) => date.getDay() },
];

/** Where the two fields that name a day stand in `CRON_FIELDS`. */
export const CRON_DAY_FIELDS: ReadonlySet<number> = new Set([2, 4]);

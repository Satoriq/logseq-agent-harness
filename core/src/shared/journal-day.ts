/** Logseq stores a journal date as one number, YYYYMMDD: 2026-11-05 is 20261105. */
const YEAR_PLACE = 10_000;
const MONTH_PLACE = 100;

const MIN_JOURNAL_DAY = 10_000_101;
const MAX_JOURNAL_DAY = 99_991_231;

/** `month` counts from 1. */
export type JournalDayParts = { year: number; month: number; day: number };

export function toJournalDay({ year, month, day }: JournalDayParts): number {
  return year * YEAR_PLACE + month * MONTH_PLACE + day;
}

/** The day on which this moment falls here. */
export function journalDayAt(timestamp: number): number {
  const date = new Date(timestamp);
  return toJournalDay({ year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() });
}

export function journalDayParts(journalDay: number): JournalDayParts {
  return {
    year: Math.floor(journalDay / YEAR_PLACE),
    month: Math.floor(journalDay / MONTH_PLACE) % MONTH_PLACE,
    day: journalDay % MONTH_PLACE,
  };
}

/** A range check only: it does not prove the day exists in the calendar. */
export function isJournalDayInRange(journalDay: number): boolean {
  return Number.isSafeInteger(journalDay) && journalDay >= MIN_JOURNAL_DAY && journalDay <= MAX_JOURNAL_DAY;
}

/** What a condition can look at. Notes come in as plain copies, so the code can change nothing. */

export type ConditionBlock = {
  text: string;
  tags: readonly string[];
  status: string | null;
  assignees: readonly string[];
  /** Property names in lower case. */
  properties: ReadonlyMap<string, readonly string[]>;
};
export type ConditionNote = ConditionBlock & {
  isPage: boolean;
  createdAt: number | null;
  changedAt: number;
  children: readonly ConditionBlock[];
};
export type ConditionPage = Omit<ConditionBlock, 'text'> & {
  title: string;
  isJournal: boolean;
  /** It is today's journal page. */
  isToday: boolean;
  changedAt: number;
  blocks: readonly ConditionBlock[];
};
export type ConditionView = { note: ConditionNote; page: ConditionPage; now: number };

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
const MS_PER_MINUTE = 60_000;
const WORD = /[\p{L}\p{N}]+/gu;

function lower(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function twoDigits(value: number): string {
  return String(value).padStart(2, '0');
}

function clock(moment: number): Record<string, unknown> {
  const date = new Date(moment);
  const month = date.getMonth() + 1;
  return {
    hour: date.getHours(),
    minute: date.getMinutes(),
    weekday: WEEKDAYS[date.getDay()],
    day: date.getDate(),
    month,
    date: `${date.getFullYear()}-${twoDigits(month)}-${twoDigits(date.getDate())}`,
  };
}

/** Functions of their own, because names in Logseq don't depend on upper and lower case. */
export const CONDITION_FUNCTIONS: ReadonlyMap<string, (view: ConditionView, inputs: readonly unknown[]) => unknown> =
  new Map<string, (view: ConditionView, inputs: readonly unknown[]) => unknown>([
    ['has', (_view, [list, name]) => Array.isArray(list) && list.some((item) => lower(item) === lower(name))],
    ['contains', (_view, [text, part]) => lower(text).includes(lower(part))],
    ['words', (_view, [text]) => (typeof text === 'string' ? (text.match(WORD)?.length ?? 0) : 0)],
    [
      'minutesSince',
      ({ now }, [moment]) => (typeof moment === 'number' ? (now - moment) / MS_PER_MINUTE : Number.POSITIVE_INFINITY),
    ],
  ]);

export function rootsOf({ note, page, now }: ConditionView): ReadonlyMap<string, unknown> {
  return new Map<string, unknown>([
    ['note', note],
    ['page', page],
    ['now', clock(now)],
  ]);
}

const NO_TIME_AGO = 0;
const EXAMPLE = 'Example';
const EXAMPLE_BLOCK: ConditionBlock = {
  ...{ text: EXAMPLE, tags: [EXAMPLE], status: 'Todo', assignees: [EXAMPLE], properties: new Map() },
};

/** To try code before a note exists for it, so that a wrong name is found while the user looks. */
export const EXAMPLE_VIEW: ConditionView = {
  note: {
    ...EXAMPLE_BLOCK,
    ...{ isPage: false, createdAt: NO_TIME_AGO, changedAt: NO_TIME_AGO, children: [EXAMPLE_BLOCK] },
  },
  page: {
    ...{ title: EXAMPLE, tags: [], status: null, assignees: [], properties: new Map(), blocks: [EXAMPLE_BLOCK] },
    ...{ isJournal: false, isToday: false, changedAt: NO_TIME_AGO },
  },
  now: NO_TIME_AGO,
};

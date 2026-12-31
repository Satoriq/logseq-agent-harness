import { JOURNAL_SUMMARIES_PAGE } from '../../../../core/src/contracts/journal-summaries.ts';
import type { SummaryRange } from '../../../../core/src/contracts/journal-summaries.ts';
import { plural } from '../../../../core/src/shared/text-format.ts';

export const SUMMARIES_CLASS = {
  hint: 'lsai-hint',
  form: 'lsai-investigation-form',
  primaryButton: 'lsai-primary',
  secondaryButton: 'lsai-btn2',
} as const;

export const SUMMARIES_KEY = 'journal-summaries';
/** While it writes, the window asks the Orchestrator this often. */
export const REFRESH_MS = 2_000;

function amount(count: number, noun: string): string {
  return `${count.toLocaleString('en-US')} ${plural(count, noun)}`;
}

export const SUMMARIES_TEXT = {
  title: 'Journal summaries',
  close: 'Close',
  about: `Every finished week of your journal in a few lines, and every finished month from its weeks. They go on the page “${JOURNAL_SUMMARIES_PAGE}”, and each line has numbered links to its notes. Search uses them for questions about a longer time.`,
  loading: 'Reading…',
  failed: 'The Orchestrator did not answer.',
  written: (weeks: number, months: number) => `Written: ${amount(weeks, 'week')}, ${amount(months, 'month')}`,
  running: (done: number, total: number, model: string) =>
    total === 0 ? `${model} is reading the journal…` : `${model}: ${done} of ${total} written`,
  range: 'How far back',
  rangeHint: 'You can add older ones later. What is written already is skipped, unless its notes changed.',
  model: (label: string) => `Written by ${label}, the model of this chat.`,
  noModel: 'Choose a Claude, Codex, API or Ollama model for this chat first. The browser-local ones can’t do this.',
  daily: 'Write new ones by itself',
  dailyHint:
    'Off: nothing is read unless you press Write. On: once a day while Logseq is open, for weeks that are over.',
  dailyQuestion: (model: string) =>
    `From now on, the notes of each finished week go to ${model} without a question, and the missing weeks of the last 3 months first. Notes that your privacy rules hide from it are left out.`,
  dailyYes: 'Turn on',
  dailyBy: (model: string) => `Once a day while Logseq is open, for weeks that are over. Written by ${model}.`,
  count: 'Count',
  countTitle: 'Shows how much would be read. Nothing is sent yet.',
  counting: 'Reading the journal…',
  counted: (weeks: number, months: number, tokens: number) =>
    `${amount(weeks, 'week')} and ${amount(months, 'month')} to write, about ${amount(tokens, 'token')} in all.`,
  sends: (model: string) =>
    `Write sends the journal notes of this time to ${model}. Notes that your privacy rules hide from it are left out.`,
  nothing: 'Everything in this time is written already.',
  start: 'Write',
  startTitle: 'Writes them on their page. A summary you changed yourself stays as it is.',
  stop: 'Stop',
  stopTitle: 'Stops at once and turns the daily run off. What is written stays.',
  stopped: 'Stopped. Nothing more is sent, and the daily run is off. What was sent already can’t be taken back.',
  remove: 'Delete summaries…',
  removeTitle: 'Deletes the summaries that were written. Your journal stays as it is.',
  removeQuestion:
    'Delete all summaries? Your journal stays, and so does every summary that you changed or wrote under.',
  removeYes: 'Delete',
  cancel: 'Cancel',
  cancelTitle: 'Leave everything as it is',
  open: 'Open the page',
} as const;

export const RANGE_LABEL: Readonly<Record<SummaryRange, string>> = {
  quarter: 'Last 3 months',
  year: 'Last year',
  all: 'The whole journal',
};

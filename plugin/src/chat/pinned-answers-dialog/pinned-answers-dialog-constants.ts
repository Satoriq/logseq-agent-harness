import type { PinFlagKind } from '../../../../core/src/contracts/pinned-answers.ts';
import { plural } from '../../../../core/src/shared/text-format.ts';

export const PINNED_CLASS = {
  hint: 'lsai-hint',
  list: 'lsai-pins',
  item: 'lsai-pin-item',
  question: 'lsai-pin-question',
  sentence: 'lsai-pin-sentence',
  flagged: 'lsai-pin-flagged',
  flag: 'lsai-pin-flag',
  source: 'lsai-pin-source',
  buttons: 'lsai-pin-buttons',
  button: 'lsai-btn2',
} as const;

export const PINNED_KEY = 'pinned-answers';
/** While one is checked, the window asks the Orchestrator this often. */
export const REFRESH_MS = 2_000;

export const PINNED_TEXT = {
  title: 'Pinned answers',
  close: 'Close',
  about:
    'Each sentence of a pinned answer keeps its sources. You see here when a source changes or is deleted, and when a newer note says something else.',
  empty: 'Nothing is pinned yet. Press the pin under a reply.',
  loading: 'Reading…',
  failed: 'The Orchestrator did not answer.',
  noQuestion: 'Pinned answer',
  checking: 'Comparing it with new notes…',
  notChecked: 'Not compared with new notes yet',
  checked: (day: string) => `Compared with new notes on ${day}`,
  flagged: (count: number) => `${count} ${plural(count, 'sentence')} to look at`,
  source: (number: number) => `[${number}]`,
  sourceTitle: 'Open this source',
  openNote: 'Open the note',
  showAll: 'Whole answer',
  showFlagged: 'Only what to look at',
  check: 'Check now',
  checkTitle: (model: string) =>
    `Looks for new notes close to this answer. ${model} compares them with it. It gets only notes that your privacy rules let it see.`,
  accept: 'Still right',
  acceptTitle: 'Clears the marks. The sources count as they are now.',
  ask: 'Ask again',
  askTitle: 'Puts the question into the message box',
  daily: (isOn: boolean) => `Every day: ${isOn ? 'on' : 'off'}`,
  dailyTitle: 'Checks it by itself once a day while Logseq is open. The model is asked only when there are new notes.',
  remove: 'Unpin',
  removeTitle: 'The chat keeps the answer',
} as const;

export const FLAG_TEXT: Readonly<Record<PinFlagKind, string>> = {
  changed: 'This source was changed.',
  gone: 'This source was deleted.',
  contradicts: 'A note says the opposite.',
  updates: 'A note has something newer.',
};

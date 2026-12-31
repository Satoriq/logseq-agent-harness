import { plural } from '../../../../core/src/shared/text-format.ts';

export const FORGET_CLASS = {
  text: 'lsai-hint',
  note: 'lsai-forget-note',
  primaryButton: 'lsai-primary',
  secondaryButton: 'lsai-btn2',
} as const;

export const FORGET_KEY = 'forget-note';
export const MAX_FORGET_CHARACTERS = 400;

export const FORGET_TEXT = {
  title: 'Forget this note',
  close: 'Close',
  loading: 'Looking for copies…',
  noOrchestrator: 'This needs the Orchestrator. Start it from the Engine menu, then try again.',
  goes: (children: number, suggestions: number) =>
    [
      'This block goes',
      children > 0 ? `, with ${children} ${plural(children, 'block')} under it` : '',
      suggestions > 0 ? `, and ${suggestions} waiting ${plural(suggestions, 'suggestion')} made from it` : '',
      '.',
    ].join(''),
  findings: (count: number) =>
    `${count} investigation ${plural(count, 'finding quotes', 'findings quote')} it, and won’t be used any more.`,
  copies: 'These also hold its words. Switch on what should go too:',
  noCopies: 'No other copy with the same words was found.',
  bin: 'Logseq keeps a deleted block in its recycle bin for 30 days.',
  confirm: 'Forget',
  confirmTitle: 'Removes the block and what you switched on',
  cancel: 'Cancel',
  working: 'Forgetting…',
  done: 'Forgotten.',
  failed: 'The Orchestrator did not answer.',
} as const;

export const FORGET_COPY = {
  chat: { label: (title: string) => `Chat “${title}”`, hint: 'Deletes the whole chat and its saved text.' },
  refused: {
    label: () => 'Refused suggestions',
    hint: 'Removes it from the list of what not to suggest. It could be suggested again.',
  },
  backup: { label: () => 'Memory backup', hint: 'Deletes the copy made when AI Memory was last shortened.' },
} as const;

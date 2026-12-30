import type { ModePrompt } from '../../../core/src/contracts/mode-prompts.ts';

export const LABELS: Record<ModePrompt, string> = {
  mention: '@ai',
  jobs: 'All jobs, including #job',
  goal: 'Goal',
  continue: 'Continue',
  kraken: 'Kraken',
  filter: 'Filter',
  investigation: 'Investigations',
  meeting: 'Meeting notes',
};

export const PROMPT_CLASS = {
  editor: 'lsai-mode-prompt',
  cancel: 'lsai-prompt-cancel',
  save: 'lsai-prompt-save',
  actions: 'lsai-prompt-actions',
  hint: 'lsai-prompt-hint',
  edit: 'lsai-edit-mode-prompt',
} as const;

export const PROMPT_TEXT = {
  save: 'Save',
  cancel: 'Cancel',
  close: 'Close prompt editor',
  closeReader: 'Close',
  edit: 'Edit prompt',
  jobs: 'Edit prompt for all jobs',
  job: 'Edit instructions for this job',
  required: 'Enter the job instructions.',
  reset: 'Save an empty prompt to restore the default',
  readError: 'Could not load the prompt.',
  saveError: 'Could not save the prompt.',
  mention: '@ai prompt',
  mentionTitle: 'Edit prompt for all @ai replies',
  goalTitle: 'Edit Goal prompt',
  continueTitle: 'Edit Continue prompt',
} as const;

export { DEFAULT_EFFORT_CHOICES } from '../../../../core/src/contracts/default-model-constants.ts';

/** "Memory sent with each message": words of the AI Memory page; Off sends none. 1,000 is the Orchestrator's default. */
export const MEMORY_WORD_SETTINGS: { label: string; words: number }[] = [
  { label: 'Off', words: 0 },
  { label: '250 words', words: 250 },
  { label: '500 words', words: 500 },
  { label: '1,000 words', words: 1_000 },
  { label: '2,000 words', words: 2_000 },
];
export const DEFAULT_MEMORY_WORDS_LABEL = '1,000 words';

/** "Save memories": the first is the default. */
export const MEMORY_SAVING_SETTINGS = { auto: 'Automatically', ask: 'Always ask' } as const;

export const OFF = 'Off';

/** The @ai settings were named for the Orchestrator's worker; these are their names on the settings page now. */
export const AI_MODEL_KEY = 'aiModel';
export const AI_WEB_KEY = 'aiWebSearch';

/** The card with the shortcut recorders goes under this heading. */
export const KEYBOARD_HEADING_KEY = 'headingKeys';

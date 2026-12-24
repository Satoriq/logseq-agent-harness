import type { KrakenSettings } from './types.ts';

export const KRAKEN_SETTINGS_KEY = 'kraken-settings';
/** "999 999 999", with its spaces. */
export const MAX_REPORT_TOKENS_CHARACTERS = 11;

export const KRAKEN_SETTINGS_TEXT = {
  title: 'Kraken settings',
  close: 'Close',
  scope: 'For all chats, from the next message on. These are also on the plugin’s settings page.',
  wrongTokens: 'Enter the longest report as a whole number of tokens, or 0 for no limit of your own.',
  save: 'Save',
  saveTitle: 'Use these settings from the next message on',
} as const;

/** Shorter than on the settings page, so the window fits a low panel. */
export const KRAKEN_SETTINGS_HINT: Record<keyof KrakenSettings, string> = {
  krakenWeb: 'After the notes, in chats where the globe is on. For Claude and Codex.',
  krakenLevelsUp:
    '1 is what links to the starting pages, 2 is also what links to those. More levels use many more tokens.',
  krakenLevelsDown: '1 is what the starting pages link to, 2 is also the links on those pages.',
  krakenReportTokens: 'A longer one is shortened before your chat gets it. 0 for no limit of your own.',
};

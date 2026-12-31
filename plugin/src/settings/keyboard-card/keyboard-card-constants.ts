import type { HelperReport, HelperSettings } from '../../../../core/src/contracts/helper-app.ts';
import type { KeyAction } from '../../contracts/plugin-contracts.ts';
import type { StoredPrefs } from '../persisted-preferences/types.ts';
import { SETTINGS_CLASS } from '../settings-section/settings-section-constants.ts';

export const KEYBOARD_CARD_CLASS = {
  card: `${SETTINGS_CLASS.card} lsai-keyboard`,
  group: 'lsai-keyboard-group',
  title: SETTINGS_CLASS.title,
  combination: 'lsai-keyboard-combination',
  checkbox: SETTINGS_CLASS.checkbox,
} as const;

export type PanelShortcutSetting = Extract<keyof StoredPrefs, `key${string}`>;
type PanelShortcut = { action: KeyAction; setting: PanelShortcutSetting; label: string };

/** They work while the chat has the focus. */
export const PANEL_SHORTCUTS: readonly PanelShortcut[] = [
  { action: 'newChat', setting: 'keyNewChat', label: 'New chat' },
  { action: 'microphone', setting: 'keyMicrophone', label: 'Mic on or off' },
  { action: 'prevTab', setting: 'keyPrevTab', label: 'Tab to the left' },
  { action: 'nextTab', setting: 'keyNextTab', label: 'Tab to the right' },
  { action: 'closeTab', setting: 'keyCloseTab', label: 'Close tab' },
];

export type GlobalShortcutSetting = Extract<keyof HelperSettings, 'shortcut' | 'voiceShortcut'>;
type GlobalShortcut = {
  setting: GlobalShortcutSetting;
  problem: Extract<keyof HelperReport, `${GlobalShortcutSetting}Problem`>;
  label: string;
};

/** The Logseq AI app registers them with the system, so they work in every program. */
export const GLOBAL_SHORTCUTS: readonly GlobalShortcut[] = [
  { setting: 'shortcut', problem: 'shortcutProblem', label: 'Show or hide the Logseq AI app' },
  { setting: 'voiceShortcut', problem: 'voiceShortcutProblem', label: 'Open the app with the mic on; again: mic off' },
];

/** The app registers new keys and tells the Orchestrator how it went; asking sooner would show the old answer. */
export const REGISTRATION_WAIT_MS = 600;

export const KEYBOARD_CARD_TEXT = {
  globalTitle: 'In every program',
  numberedChatTabs: 'Switch to the first nine chat tabs',
  modifier: 'Chat tab modifier',
  panelTitle: 'While the chat has the focus',
  checking: 'Checking the Logseq AI app…',
  needsApp: 'These two need the Logseq AI app. Install it above, under Logseq AI app.',
  noOrchestrator: 'These two belong to the Logseq AI app, and the Orchestrator that runs it does not answer.',
  notAKey: 'Use Command, Control or Alt together with a letter, a digit, an arrow or a punctuation key.',
  taken: (label: string) => `"${label}" already has these keys.`,
  combination: 'Enable combination: open → mic on → mic off → send',
  combinationHint:
    'Each press advances one step. While waiting for a reply, press again to hide the app if the shortcut opened it. ' +
    'After the reply, or if the app was already open, the next press turns the mic on for a new message.',
  combinationFailed: (why: string) => `Not saved: ${why}`,
  outdatedOrchestrator: 'this Orchestrator does not have it yet. Restart the Orchestrator.',
  refused: (why: string) => `Saved, but it does not work: ${why}`,
} as const;

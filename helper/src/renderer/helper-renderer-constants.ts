/** Names and texts of the helper's window (`docs/FLOATING-CHAT-PLAN.md`, Phase 5). */

export const HELPER_WINDOW_CLASS = 'lsai-helper-window';
export const SELF_CHECK_HASH = '#self-check';

/** The panel's preferences, kept in the window's own storage (the app has no Logseq settings). */
export const PREFERENCES_STORAGE_KEY = 'lsai-helper-preferences';

export const DARK_SCHEME_QUERY = '(prefers-color-scheme: dark)';

/** The Logseq colours the panel's CSS borrows, for a window outside Logseq. */
export const THEME_COLORS = {
  dark: {
    '--ls-primary-background-color': '#1f1f1f',
    '--ls-primary-text-color': '#e6e6e6',
    '--ls-error-text-color': '#ff6b6b',
  },
  light: {
    '--ls-primary-background-color': '#ffffff',
    '--ls-primary-text-color': '#262626',
    '--ls-error-text-color': '#d64545',
  },
} as const;

/**
 * The frameless window is moved by the panel's head; its buttons and tabs stay clickable. `#lsai-panel` in the
 * selector: the panel's own `#lsai-panel .lsai-head { no-drag }` (for Logseq's title bar) would win otherwise.
 */
export const HELPER_WINDOW_CSS = `
html.${HELPER_WINDOW_CLASS} #lsai-panel .lsai-head {
  -webkit-app-region: drag;
  cursor: grab;
  user-select: none;
}
html.${HELPER_WINDOW_CLASS} #lsai-panel .lsai-head:active {
  cursor: grabbing;
}
html.${HELPER_WINDOW_CLASS} #lsai-panel .lsai-head :is(button, a, input, select, textarea, label, [role='tab'], [draggable='true'], [tabindex], .lsai-float-settings) {
  -webkit-app-region: no-drag;
}
.lsai-self-check { font: 13px/1.5 system-ui, sans-serif; padding: 18px 22px; color: var(--ls-primary-text-color);
  background: var(--ls-primary-background-color); min-height: 100vh; box-sizing: border-box; }
.lsai-self-check h1 { font-size: 17px; margin: 0 0 14px; }
.lsai-self-check section { margin: 0 0 16px; }
.lsai-self-check h2 { font-size: 13px; margin: 0 0 4px; }
.lsai-self-check p { margin: 0 0 6px; opacity: 0.85; }
.lsai-self-check meter { width: 100%; height: 14px; }
.lsai-self-check button { margin-right: 8px; }
`;

export const SELF_CHECK_CLASS = 'lsai-self-check';
export const SELF_CHECK_BUTTON_CLASS = 'lsai-self-check-button';
export const MICROPHONE_TEST_MS = 10_000;
/** Loudness of a level meter: RMS of the samples, scaled so speech fills most of the bar. */
export const METER_GAIN = 4;
export const PERCENT = 100;
export const BYTES_PER_MB = 1_000_000;

/** The app window's settings menu. */
export const APP_MENU_TEXT = {
  menu: 'Window settings',
  pinNote: 'Above every app, on every desktop. Idle opacity applies when the window loses focus.',
  notes: [
    'Change the global shortcuts in Logseq Settings → Keyboard shortcuts. Manage startup in Logseq Settings → Logseq AI app.',
  ],
} as const;

export const HELPER_WINDOW_TEXT = {
  currentPage: 'Current Logseq page',
  noOrchestratorSetup: 'Start Logseq with the Logseq AI plugin: its Orchestrator serves this window.',
  openInLogseq: 'This opens in Logseq.',
  renameInLogseq: 'Rename the page in Logseq: this window cannot change Logseq itself.',
  voiceNotInstalled:
    'The voice model is not installed in the Logseq AI app (it keeps its own copy). Open Self-check from its ' +
    'menu-bar or tray icon and install it there.',
  title: 'Logseq AI: self-check',
  orchestrator: 'Orchestrator',
  orchestratorConnected: 'Connected. The chat window reaches its chats.',
  orchestratorMissing:
    'Not connected. Start Logseq (its Orchestrator), and check that the helper app is installed there.',
  shortcut: 'Shortcuts',
  shortcutNone: 'No shortcut is set. Set one in Logseq Settings → Keyboard shortcuts.',
  shortcutRegistered: (keys: string) => `${keys} shows and hides the chat from any app.`,
  voiceShortcutNone: 'No shortcut for the mic is set.',
  voiceShortcutRegistered: (keys: string) => `${keys} opens the chat with the mic on; pressed again, it stops the mic.`,
  shortcutFailed: (keys: string, why: string) => `${keys} could not be registered: ${why}`,
  microphone: 'Microphone',
  microphoneState: (state: string) => `System permission: ${state}.`,
  microphoneTest: 'Test microphone',
  microphoneHint: 'Speak: the bar moves when the app hears you. The test stops after 10 seconds.',
  microphoneFailed: (why: string) => `The microphone did not start: ${why}`,
  gpu: 'WebGPU',
  gpuReady: (name: string) => `Available${name ? `: ${name}` : ''}. Dictation runs on this computer.`,
  gpuMissing: 'Not available. Dictation needs WebGPU.',
  voice: 'Voice model',
  voiceInstalled: (label: string) => `${label} is installed for this app.`,
  voiceMissing: (label: string) => `${label} is not installed for this app.`,
  voiceProgress: (megabytes: number) => `Downloading: ${megabytes} MB…`,
  voiceFailed: (why: string) => `The download failed: ${why}`,
  voiceInstall: 'Install voice model',
  version: (electron: string) => `Electron ${electron}`,
} as const;

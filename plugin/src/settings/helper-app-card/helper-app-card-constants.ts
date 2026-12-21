/** The "Logseq AI app" card on Logseq's settings page (`docs/FLOATING-CHAT-PLAN.md`, Phase 6). */

export const HELPER_APP_CLASS = {
  card: 'lsai-helper-app lsai-native-model-card',
  body: 'lsai-helper-app-body',
  row: 'lsai-helper-app-row',
  field: 'lsai-helper-app-field',
  input: 'lsai-pill-input lsai-helper-app-shortcut',
  primaryButton: 'lsai-write-btn lsai-write-yes',
  button: 'lsai-write-btn',
  command: 'lsai-helper-app-command',
} as const;

/** While an install runs, the card asks how far it is this often. */
export const HELPER_POLL_MS = 1_000;
export const BYTES_PER_MB = 1_000_000;
export const PERCENT = 100;

/** A Bridge without the helper routes answers 404. */
export const OUTDATED_BRIDGE_ERROR = /not found|404/i;

export const HELPER_APP_TEXT = {
  intro:
    'A small app with this chat in its own window, above every other app, shown and hidden with a shortcut from ' +
    'anywhere. It talks to the Bridge, so it needs the Bridge running.',
  noBridge: 'Set up the Bridge first: the app is built and run by it.',
  outdatedBridge: 'Update the Bridge to use the app: this Bridge does not have it yet.',
  offline: 'The Bridge did not answer. Start it, then open this page again.',
  checking: 'Checking the app…',
  unsupported: 'The app is not available on this system yet.',
  install: (megabytes: number) => `Install (${megabytes} MB download)`,
  confirmInstall: (version: string, megabytes: number) =>
    `This downloads Electron ${version} (${megabytes} MB) from Electron's official GitHub releases, checks its ` +
    'fingerprint (SHA-256) and builds the Logseq AI app on this computer. No administrator rights. Continue?',
  update: (version: string) => `Update to Electron ${version}`,
  confirmRemove: 'Remove the Logseq AI app and its Electron files? Its settings stay.',
  remove: 'Remove',
  toggle: 'Show or hide chat',
  installed: (version: string, running: boolean) =>
    `Installed (Electron ${version}). ${running ? 'Running.' : 'Not running.'}`,
  phase: {
    downloading: (done: number, total: number) => `Downloading ${done} of ${total} MB…`,
    checking: 'Checking the download…',
    extracting: 'Unpacking…',
    assembling: 'Building the app…',
    finished: 'Installed.',
  },
  failed: (why: string) => `The last install failed: ${why}`,
  linuxSandbox: "Electron's sandbox is blocked on this system. Run this once in a terminal, then start the app:",
  autoStart: 'Start with the Bridge (and again after a crash)',
  shortcut: 'Show or hide Logseq AI app (global)',
  shortcutHint: 'Press a key combination, then Save. Escape cancels recording.',
  shortcutSave: 'Save',
  shortcutFailed: (why: string) => `The shortcut did not work: ${why}`,
  record: 'Record shortcut',
  recording: 'Press a shortcut…',
  cancel: 'Cancel',
  reset: 'Reset',
  clear: 'Clear',
  disabled: 'Off',
  saved: 'Saved.',
  actionFailed: (why: string) => `That did not work: ${why}`,
} as const;

/** Electron's name for a key, by the `KeyboardEvent.code` of keys whose code is not already that name. */
export const ELECTRON_KEYS: ReadonlyMap<string, string> = new Map([
  ['Minus', '-'],
  ['Equal', '='],
  ['BracketLeft', '['],
  ['BracketRight', ']'],
  ['Backslash', '\\'],
  ['Semicolon', ';'],
  ['Quote', "'"],
  ['Comma', ','],
  ['Period', '.'],
  ['Slash', '/'],
  ['Backquote', '`'],
  ['ArrowUp', 'Up'],
  ['ArrowDown', 'Down'],
  ['ArrowLeft', 'Left'],
  ['ArrowRight', 'Right'],
]);

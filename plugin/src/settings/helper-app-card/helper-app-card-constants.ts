/** The "Logseq AI app" card on Logseq's settings page (`docs/FLOATING-CHAT-PLAN.md`, Phase 6). */

import { SETTINGS_CLASS } from '../settings-section/settings-section-constants.ts';

export const HELPER_APP_CLASS = {
  card: `lsai-helper-app ${SETTINGS_CLASS.card}`,
  body: 'lsai-helper-app-body',
  row: 'lsai-helper-app-row',
  field: 'lsai-helper-app-field',
  primaryButton: SETTINGS_CLASS.mainButton,
  button: SETTINGS_CLASS.button,
  checkbox: SETTINGS_CLASS.checkbox,
  command: 'lsai-helper-app-command',
} as const;

/** While an install runs, the card asks how far it is this often. */
export const HELPER_POLL_MS = 1_000;
export const BYTES_PER_MB = 1_000_000;
export const PERCENT = 100;

/** An Orchestrator without the helper routes answers 404. */
export const OUTDATED_ORCHESTRATOR_ERROR = /not found|404/i;

export const HELPER_APP_TEXT = {
  noOrchestrator: 'Set up the Orchestrator first: the app is built and run by it.',
  outdatedOrchestrator: 'Update the Orchestrator to use the app: this Orchestrator does not have it yet.',
  offline: 'The Orchestrator did not answer. Start it, then open this page again.',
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
  autoStart: 'Start with the Orchestrator (and again after a crash)',
  saved: 'Saved.',
  actionFailed: (why: string) => `That did not work: ${why}`,
} as const;

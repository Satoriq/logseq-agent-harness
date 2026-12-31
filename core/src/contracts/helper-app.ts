/**
 * The Logseq AI helper app's contract with the Orchestrator: the files the Orchestrator writes for it, the settings it
 * follows, the events the Orchestrator sends it and the shortcut rules. Browser-safe, so the Orchestrator, the helper's
 * main process and its window share one definition.
 */

export const HELPER_SCHEME = 'logseq-ai-helper';
export const HELPER_HOST = 'app';
/** The helper window's origin, which the Orchestrator allows besides Logseq's. Never `null`. */
export const HELPER_ORIGIN = `${HELPER_SCHEME}://${HELPER_HOST}`;

export const HELPER_PATHS = {
  events: '/v1/helper/events',
  state: '/v1/helper/state',
} as const;

/** `helper-location.json` in the Orchestrator data folder (owner-only). The loader inside the app reads it. */
export type HelperLocation = {
  /** The helper's main script, in the plugin folder the Orchestrator runs from. */
  main: string;
  orchestratorUrl: string;
  /** `{ "token": "…" }`, owner-only. */
  tokenFile: string;
  settingsFile: string;
};

export type HelperSettings = {
  /** The Orchestrator starts the helper when it starts, and again after a crash. */
  autoStart: boolean;
  /** Electron accelerator that shows and hides the window from any app. Empty: none. */
  shortcut: string;
  /** Accelerator that opens the window with the mic on, and stops the mic when pressed again. Empty: none. */
  voiceShortcut: string;
  /** `shortcut` goes through a whole voice message: open, mic on, mic off, send, hide. */
  shortcutCombination: boolean;
  /** Percent, while the window has no focus. */
  idleOpacity: number;
  /** Above other apps' windows, on every desktop. */
  alwaysOnTop: boolean;
};

/** What the app's own window menu may change; the shortcut and start stay with the plugin's settings page. */
export type HelperWindowSettings = Pick<HelperSettings, 'alwaysOnTop' | 'idleOpacity'>;

export const HELPER_OPACITY = { min: 20, max: 100 } as const;
export const HELPER_SHORTCUT_MAX_CHARS = 64;

export const DEFAULT_HELPER_SETTINGS: HelperSettings = {
  autoStart: true,
  shortcut: 'CommandOrControl+Shift+Space',
  voiceShortcut: 'Alt+Shift+Space',
  shortcutCombination: false,
  idleOpacity: HELPER_OPACITY.max,
  alwaysOnTop: true,
};

/** Sent by the Orchestrator over the helper's event stream. */
export type HelperEvent =
  { type: 'toggle' } | { type: 'show' } | { type: 'quit' } | { type: 'settings'; settings: HelperSettings };

export type HelperInstallPhase = 'downloading' | 'checking' | 'extracting' | 'assembling' | 'finished' | 'failed';

/** Where an install is, for the panel and the CLI. */
export type HelperProgress = {
  phase: HelperInstallPhase;
  bytes: number;
  totalBytes: number;
  /** Why it failed, in plain words. */
  error?: string;
};

/** Whether Electron's sandbox can start on Linux, and the one command that fixes it when it cannot. */
export type LinuxSandbox = { state: 'ready' } | { state: 'blocked'; command: string };

/** Safe facts the panel may show. Paths are the user's own app folders, never note content. */
export type HelperStatus = {
  /** A pinned Electron exists for this system. */
  supported: boolean;
  installed: boolean;
  /** The installed Electron version. */
  version: string | null;
  pinnedVersion: string;
  /** Bytes a first install or an update downloads. */
  downloadBytes: number;
  updateAvailable: boolean;
  /** The app (macOS) or the Electron folder (Windows, Linux). */
  path: string | null;
  linuxSandbox?: LinuxSandbox;
  /** The running or the last install, until the Orchestrator restarts. */
  progress: HelperProgress | null;
};

/** Whether the helper runs (its event stream is open) and what it last said about its shortcut. */
export type HelperRunState = { running: boolean; report: HelperReport | null };

/** `GET /v1/helper`: what the settings card shows. */
export type HelperOverview = HelperStatus & { run: HelperRunState; settings: HelperSettings };

export type ShortcutState = 'registered' | 'failed' | 'none';

/** What the helper tells the Orchestrator about itself. */
export type HelperReport = {
  shortcut: ShortcutState;
  shortcutProblem?: string;
  /** The same for the voice shortcut; an app from before it says nothing. */
  voiceShortcut?: ShortcutState;
  voiceShortcutProblem?: string;
  /** The user quit it from its menu: the Orchestrator does not start it again until asked. */
  quitting?: boolean;
};

const SHORTCUT_STATES: readonly ShortcutState[] = ['registered', 'failed', 'none'];
const REPORT_PROBLEM_MAX_CHARS = 300;

function shortcutStateFrom(value: unknown): ShortcutState | undefined {
  return SHORTCUT_STATES.find((state) => state === value);
}

function problemFrom(value: unknown): string {
  return typeof value === 'string' ? value.slice(0, REPORT_PROBLEM_MAX_CHARS) : '';
}

/** A report from the helper, or null when the body is not one. */
export function parseHelperReport(value: unknown): HelperReport | null {
  if (!isRecord(value)) return null;

  const shortcut = shortcutStateFrom(value.shortcut);
  if (!shortcut) return null;

  const problem = problemFrom(value.shortcutProblem);
  const voiceShortcut = shortcutStateFrom(value.voiceShortcut);
  const voiceProblem = problemFrom(value.voiceShortcutProblem);
  return {
    shortcut,
    ...(problem ? { shortcutProblem: problem } : {}),
    ...(voiceShortcut ? { voiceShortcut } : {}),
    ...(voiceProblem ? { voiceShortcutProblem: voiceProblem } : {}),
    ...(value.quitting === true ? { quitting: true } : {}),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isHelperLocation(value: unknown): value is HelperLocation {
  return (
    isRecord(value) &&
    typeof value.main === 'string' &&
    typeof value.orchestratorUrl === 'string' &&
    typeof value.tokenFile === 'string' &&
    typeof value.settingsFile === 'string'
  );
}

function opacityFrom(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_HELPER_SETTINGS.idleOpacity;

  return Math.min(HELPER_OPACITY.max, Math.max(HELPER_OPACITY.min, Math.round(value)));
}

function shortcutFrom(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;

  const shortcut = value.trim();
  return shortcut === '' || acceleratorProblem(shortcut, 'any') === null ? shortcut : fallback;
}

/** Settings from a file or a request: anything missing or wrong takes its default. */
export function parseHelperSettings(value: unknown): HelperSettings {
  const record = isRecord(value) ? value : {};
  const shortcut = shortcutFrom(record.shortcut, DEFAULT_HELPER_SETTINGS.shortcut);
  const voiceShortcut = shortcutFrom(record.voiceShortcut, DEFAULT_HELPER_SETTINGS.voiceShortcut);
  return {
    autoStart: typeof record.autoStart === 'boolean' ? record.autoStart : DEFAULT_HELPER_SETTINGS.autoStart,
    shortcut,
    // One combination can do only one thing, and showing the window came first.
    voiceShortcut: voiceShortcut === shortcut ? '' : voiceShortcut,
    shortcutCombination: record.shortcutCombination === true,
    idleOpacity: opacityFrom(record.idleOpacity),
    alwaysOnTop: typeof record.alwaysOnTop === 'boolean' ? record.alwaysOnTop : DEFAULT_HELPER_SETTINGS.alwaysOnTop,
  };
}

/** A change from the app's window menu: only its own fields, each only when given. */
export function parseWindowSettings(value: unknown): Partial<HelperWindowSettings> {
  const record = isRecord(value) ? value : {};
  return {
    ...(typeof record.alwaysOnTop === 'boolean' ? { alwaysOnTop: record.alwaysOnTop } : {}),
    ...(record.idleOpacity === undefined ? {} : { idleOpacity: opacityFrom(record.idleOpacity) }),
  };
}

export function isHelperEvent(value: unknown): value is HelperEvent {
  if (!isRecord(value)) return false;
  if (value.type === 'settings') return isRecord(value.settings);

  return value.type === 'toggle' || value.type === 'show' || value.type === 'quit';
}

const MODIFIERS: ReadonlySet<string> = new Set([
  'Command',
  'Cmd',
  'Control',
  'Ctrl',
  'CommandOrControl',
  'CmdOrCtrl',
  'Alt',
  'Option',
  'AltGr',
  'Shift',
  'Super',
  'Meta',
]);
/** Shift alone only changes the character; one of these makes it a shortcut. */
const MAIN_MODIFIERS: ReadonlySet<string> = new Set([
  'Command',
  'Cmd',
  'Control',
  'Ctrl',
  'CommandOrControl',
  'CmdOrCtrl',
  'Alt',
  'Option',
  'Super',
  'Meta',
]);
const CONTROL_KEYS: ReadonlySet<string> = new Set(['Control', 'Ctrl', 'CommandOrControl', 'CmdOrCtrl']);
const ALT_KEYS: ReadonlySet<string> = new Set(['Alt', 'Option']);
const NAMED_KEYS: ReadonlySet<string> = new Set([
  'Space',
  'Tab',
  'Backspace',
  'Delete',
  'Insert',
  'Return',
  'Enter',
  'Up',
  'Down',
  'Left',
  'Right',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'Escape',
  'Esc',
  'Plus',
]);
const SINGLE_KEY = /^[A-Z0-9`\-=[\];',./\\]$/u;
const FUNCTION_KEY = /^F([1-9]|1\d|2[0-4])$/u;

function isKey(part: string): boolean {
  return SINGLE_KEY.test(part) || FUNCTION_KEY.test(part) || NAMED_KEYS.has(part);
}

/** Why a shortcut can't be used, or null. `platform` is Node's name, or 'any' to check only the shape. */
export function acceleratorProblem(shortcut: string, platform: string): string | null {
  if (shortcut.length > HELPER_SHORTCUT_MAX_CHARS) return 'The shortcut is too long.';

  const parts = shortcut.split('+');
  const key = parts.at(-1) ?? '';
  const modifiers = parts.slice(0, -1);
  if (!isKey(key)) return `"${key}" is not a key Electron knows. Use a letter, digit, F1–F24 or a key name.`;
  if (modifiers.some((modifier) => !MODIFIERS.has(modifier))) return 'Use Command, Control, Alt, Shift or Super.';

  if (!modifiers.some((modifier) => MAIN_MODIFIERS.has(modifier))) {
    return 'Add Command, Control, Alt or Super, or the shortcut takes over ordinary typing.';
  }

  // On Windows and Linux, Control+Alt is AltGr: keyboard layouts type characters with it.
  const isAltGr =
    modifiers.some((modifier) => CONTROL_KEYS.has(modifier)) && modifiers.some((modifier) => ALT_KEYS.has(modifier));
  return isAltGr && platform !== 'darwin' && platform !== 'any'
    ? 'Control+Alt types characters on many keyboard layouts (AltGr). Pick another combination.'
    : null;
}

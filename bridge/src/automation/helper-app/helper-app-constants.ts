/** Names, places and limits of the Logseq AI helper app (`docs/FLOATING-CHAT-PLAN.md`, Phase 2). */

export const HELPER_APP_NAME = 'Logseq AI';

/** Official Electron releases. The pinned SHA-256 decides whether a download is used, not this host. */
export const ELECTRON_DOWNLOAD_BASE = 'https://github.com/electron/electron/releases/download';

/** Inside the Bridge data folder. */
export const HELPER_FOLDER = {
  root: 'helper',
  downloads: 'downloads',
  staging: 'staging',
  runtime: 'runtime',
} as const;

export const HELPER_FILE = {
  location: 'helper-location.json',
  /** The helper's own Bridge token: owner-only. */
  token: 'helper-token.json',
  settings: 'helper-settings.json',
  record: 'install.json',
  lock: 'install.lock',
  /** Written into Electron's `resources/app/`. */
  loader: 'loader.js',
  loaderConfig: 'loader.json',
  packageJson: 'package.json',
  defaultApp: 'default_app.asar',
  partialDownload: '.part',
} as const;

/** What Electron's zip holds, and where our loader goes, per system. */
export const ELECTRON_LAYOUT = {
  darwin: {
    bundle: 'Electron.app',
    executable: ['Contents', 'MacOS', 'Electron'],
    resources: ['Contents', 'Resources'],
    infoPlist: ['Contents', 'Info.plist'],
    framework: ['Contents', 'Frameworks', 'Electron Framework.framework', 'Electron Framework'],
  },
  win32: { executable: ['electron.exe'], resources: ['resources'] },
  linux: { executable: ['electron'], resources: ['resources'], sandbox: ['chrome-sandbox'] },
} as const;

/** macOS: the app in the user's own Applications folder, needing no administrator rights. */
export const MACOS_APP = {
  folder: 'Applications',
  bundle: `${HELPER_APP_NAME}.app`,
  bundleId: 'local.logseq-ai.helper',
  microphoneUse: 'Logseq AI uses the microphone only while you dictate into the chat.',
} as const;

/** Info.plist keys set with `plutil -replace`, which adds a key that is missing. */
export const MACOS_PLIST_STRINGS: readonly (readonly [key: string, value: string])[] = [
  ['CFBundleName', HELPER_APP_NAME],
  ['CFBundleDisplayName', HELPER_APP_NAME],
  ['CFBundleIdentifier', MACOS_APP.bundleId],
  ['NSMicrophoneUsageDescription', MACOS_APP.microphoneUse],
];
/** No Dock icon: the helper lives in the menu bar (Phase 3). */
export const MACOS_PLIST_BOOLEANS: readonly (readonly [key: string, value: boolean])[] = [['LSUIElement', true]];

/** System programs, by full path, so PATH cannot swap them. */
export const SYSTEM_TOOL = {
  ditto: '/usr/bin/ditto',
  plutil: '/usr/bin/plutil',
  codesign: '/usr/bin/codesign',
  unzip: '/usr/bin/unzip',
  open: '/usr/bin/open',
  windowsTar: 'System32\\tar.exe',
} as const;

export const UNIX_TOOL_PATH = '/usr/bin:/bin:/usr/sbin:/sbin';

/** Command-line switches the helper understands (`helper/src/main`). */
export const HELPER_ARGUMENT = {
  /** Start in the tray, without showing the window. */
  background: '--background',
  toggle: '--toggle',
  x11: '--ozone-platform=x11',
} as const;

export const WINDOWS_ROOT_FALLBACK = 'C:\\Windows';

/** Owner-only for what decides which code runs (the location file) and for downloads; readable for the loader. */
export const HELPER_FILE_MODE = { private: 0o600, public: 0o644 } as const;

/** The loader's `package.json`: Electron takes the app's name from `productName`. */
export const LOADER_PACKAGE = { name: 'logseq-ai-helper', moduleType: 'commonjs', appFolder: 'app' } as const;

/**
 * Electron's fuse wire (`@electron/fuses`, checked in Electron 42's framework binary): the sentinel, then a
 * version byte, a length byte and one byte per fuse.
 */
export const ELECTRON_FUSES = {
  sentinel: 'dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX',
  version: 1,
  disabled: 0x30,
  removed: 0x72,
  /**
   * RunAsNode, EnableNodeOptionsEnvironmentVariable and EnableNodeCliInspectArguments. On, they let any
   * program run our signed app as Node and use its microphone permission.
   */
  nodeFuses: [0, 2, 3],
} as const;

/** Linux: Electron's sandbox needs unprivileged user namespaces or a setuid `chrome-sandbox`. */
export const LINUX_SANDBOX = {
  apparmorSetting: '/proc/sys/kernel/apparmor_restrict_unprivileged_userns',
  debianSetting: '/proc/sys/kernel/unprivileged_userns_clone',
  setuidMode: 0o4000,
  rootUser: 0,
} as const;

export const HELPER_LIMIT = {
  /** About 160 MB at a slow 100 kB/s takes under half an hour. */
  downloadTimeoutMs: 45 * 60_000,
  /** Extracting, signing and verifying 120 MB of Electron takes well under this. */
  toolTimeoutMs: 5 * 60_000,
  /** Electron's zips unpack to about 300 MB; anything far larger is not a real release. */
  maxUnpackedBytes: 2 * 1024 ** 3,
  maxZipEntries: 20_000,
} as const;

/**
 * Deletes a folder with the app in it. Windows refuses while the app that was just asked to quit still closes, so
 * it is tried again, each time a bit later, for about 11 seconds in all.
 */
export const REMOVE_APP_FOLDER = { recursive: true, force: true, maxRetries: 10, retryDelay: 200 } as const;

/** Restarting a helper that stopped without being asked to. */
export const HELPER_SUPERVISION = {
  /** Waits before each new start; the last one repeats. */
  backoffMs: [5_000, 30_000, 2 * 60_000, 10 * 60_000],
  /** Connected this long, the helper counts as healthy again and the next restart waits the shortest time. */
  healthyAfterMs: 60_000,
  /** A start that has not connected after this counts as a failed start. */
  connectTimeoutMs: 30_000,
  /** Server-sent comment that keeps the event stream from idling out. */
  heartbeatMs: 15_000,
} as const;

export const HELPER_TEXT = {
  unsupported: (system: string) => `The helper app has no pinned Electron for ${system}.`,
  busy: (pid: number) => `An install of the helper app is already running (process ${pid}).`,
  sizeMismatch: (bytes: number, expected: number) =>
    `The download has ${bytes} bytes, but the pinned Electron has ${expected}. Nothing was installed.`,
  checksumMismatch:
    'The download does not match the pinned fingerprint (SHA-256). It was deleted; nothing was installed.',
  httpError: (status: number) => `Electron's download answered HTTP ${status}. Nothing was installed.`,
  unzipMissing:
    '`unzip` is not installed. Install it with your package manager (for example `sudo apt install unzip`), then try again.',
  badLayout: (path: string) => `Electron's zip does not hold ${path}. Nothing was installed.`,
  toolFailed: (tool: string, detail: string) => `${tool} failed: ${detail}`,
  noFuses: "Electron's fuses were not found in its framework, so the app could not be secured. Nothing was installed.",
  missingLoader: 'This Bridge was installed without the helper loader script.',
  installRunning: 'The helper app is being installed. Wait until that has finished.',
  notInstalled: 'The helper app is not installed.',
} as const;

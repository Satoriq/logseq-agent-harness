import { toMilliseconds } from '../../../../core/src/shared/units.ts';

/** System programs, by full path, so PATH cannot swap them. */
export const ARCHIVE_TOOL = {
  ditto: '/usr/bin/ditto',
  unzip: '/usr/bin/unzip',
  windowsTar: 'System32\\tar.exe',
} as const;

export const UNIX_TOOL_PATH = '/usr/bin:/bin:/usr/sbin:/sbin';
export const WINDOWS_ROOT_FALLBACK = 'C:\\Windows';

/** Extracting, signing and verifying 120 MB of Electron takes well under this. */
export const TOOL_TIMEOUT_MS = toMilliseconds({ minutes: 5 });

/** Only the user's own account may read or change a download. */
export const DOWNLOAD_FILE_MODE = 0o600;

export const ARCHIVE_TEXT = {
  sizeMismatch: (product: string, bytes: number, expected: number) =>
    `The download has ${bytes} bytes, but the pinned ${product} has ${expected}. Nothing was installed.`,
  checksumMismatch:
    'The download does not match the pinned fingerprint (SHA-256). It was deleted; nothing was installed.',
  httpError: (product: string, status: number) =>
    `The download of ${product} answered HTTP ${status}. Nothing was installed.`,
  tooLarge: 'The zip unpacks to far more than its release should. Nothing was installed.',
  unzipMissing:
    '`unzip` is not installed. Install it with your package manager (for example `sudo apt install unzip`), then try again.',
  toolFailed: (tool: string, detail: string) => `${tool} failed: ${detail}`,
} as const;

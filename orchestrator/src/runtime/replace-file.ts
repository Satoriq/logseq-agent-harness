import { rename } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

/** What Windows answers while a virus scanner, the search indexer or another program has the file open. */
const BUSY_FILE_ERRORS: ReadonlySet<string | undefined> = new Set(['EPERM', 'EACCES', 'EBUSY']);
/** Each wait is twice the last, 1.3 seconds in all: enough for a scanner, and a real refusal still shows up soon. */
const RETRY = { count: 7, firstDelayMs: 10 } as const;

type Rename = (from: string, to: string) => Promise<void>;
export type ReplaceOptions = {
  platform?: NodeJS.Platform;
  /** The `rename` to use: Electron's plain one for app folders (see `archiveSafeFileSystem`). */
  rename?: Rename;
};

function isBusy(error: unknown): boolean {
  return BUSY_FILE_ERRORS.has((error as NodeJS.ErrnoException).code);
}

/**
 * Moves a file or folder into place. Windows refuses that for a moment while another program has either one open,
 * so there it tries again. The other systems replace open files without trouble, and an error there is final.
 */
export async function replaceFile(from: string, to: string, options: ReplaceOptions = {}): Promise<void> {
  const { platform = process.platform, rename: move = rename } = options;
  const retries = platform === 'win32' ? RETRY.count : 0;

  for (let attempt = 0; attempt < retries; attempt += 1) {
    try {
      return await move(from, to);
    } catch (error) {
      if (!isBusy(error)) throw error;

      await delay(RETRY.firstDelayMs * 2 ** attempt);
    }
  }

  await move(from, to);
}

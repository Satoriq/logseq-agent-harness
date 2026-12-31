import { isRecord } from '../../../../core/src/shared/guards.ts';
import { copyFile, readFile } from 'node:fs/promises';
import { writeFileAtomic } from '../orchestrator-configuration/index.ts';
import type { StoredSettings } from './types.ts';
import { SettingsError } from './setting-values.ts';
/** Shown instead of an answer: without the list, nothing can say which text must stay out. */
export const DAMAGED_BANNED_WORDS =
  "Your banned words can't be read because settings.json is damaged, so nothing was sent. Restore a valid settings.json before retrying.";
/** Added to the name of a damaged settings file before a new one replaces it. */
const DAMAGED_FILE_SUFFIX = '.damaged';
export class SettingsStorage {
  #file: string;
  /** What the file said when it could last be read. A file damaged later must not undo your choices. */
  #lastGood: StoredSettings | null = null;
  /** One settings file belongs to this instance: serialize updates so their read/merge/write cycle is whole. */
  #writes: Promise<void> = Promise.resolve();
  constructor(file: string) {
    this.#file = file;
  }
  /** The saved settings, or null when the file is there but can't be read. A missing file is a new setup. */
  async #readFile(): Promise<StoredSettings | null> {
    try {
      const parsed = JSON.parse(await readFile(this.#file, 'utf8')) as unknown;
      return isRecord(parsed) ? parsed : null;
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'ENOENT' ? {} : null;
    }
  }

  /** As `#readFile`, but a file damaged while the Orchestrator runs keeps its last readable contents. */
  async readIntact(): Promise<StoredSettings | null> {
    this.#lastGood = (await this.#readFile()) ?? this.#lastGood;
    return this.#lastGood;
  }

  async read(): Promise<StoredSettings> {
    return (await this.readIntact()) ?? {};
  }

  async write(patch: StoredSettings): Promise<void> {
    // Keep a damaged file for repair by hand. Saving chats stays off until it is chosen again.
    if ((await this.#readFile()) === null) await copyFile(this.#file, `${this.#file}${DAMAGED_FILE_SUFFIX}`);

    const current = await this.readIntact();
    if (!current) throw new SettingsError(DAMAGED_BANNED_WORDS);

    const updated = { ...current, ...patch };
    await writeFileAtomic(this.#file, `${JSON.stringify(updated, null, 2)}\n`);
    this.#lastGood = updated;
  }

  enqueueWrite<T>(work: () => Promise<T>): Promise<T> {
    const pendingWrite = this.#writes.then(work, work);
    // Keep the queue usable after a rejected input or a disk error, while returning that error to
    // the caller that caused it.
    this.#writes = pendingWrite.then(
      () => undefined,
      () => undefined,
    );
    return pendingWrite;
  }
}

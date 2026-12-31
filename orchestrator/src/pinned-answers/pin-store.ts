import { randomUUID } from 'node:crypto';
import { readdir, readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import type { PinFlag } from '../../../core/src/contracts/pinned-answers.ts';
import { isRecord, isUuid } from '../../../core/src/shared/guards.ts';
import { writeFileAtomic } from '../configuration/orchestrator-configuration/index.ts';

const FILE_EXTENSION = '.json';

/** A cited note, and a fingerprint of it at the time when the sentence was right. */
export type PinSource = { uuid: string; fingerprint: string | null };
export type StoredSentence = {
  text: string;
  sources: PinSource[];
  /** What a model found. Flags about the sources are worked out anew each time. */
  found: PinFlag[];
};
export type StoredPin = {
  version: 1;
  id: string;
  graph: string;
  chatId: string;
  messageId: string;
  /** Who wrote the answer. Nobody else is sent it. */
  provider: string;
  model: string;
  question: string;
  sentences: StoredSentence[];
  pinnedAt: number;
  checkedAt: number | null;
  isDaily: boolean;
  /** Notes that were compared with it, by id, with their fingerprints. */
  seen: Record<string, string>;
};

function isStoredPin(value: unknown): value is StoredPin {
  return (
    isRecord(value) &&
    value.version === 1 &&
    typeof value.id === 'string' &&
    typeof value.graph === 'string' &&
    Array.isArray(value.sentences) &&
    isRecord(value.seen)
  );
}

export function newPinId(): string {
  return randomUUID();
}

/** One file for each pinned answer. Like a saved chat, it holds the text of the answer. */
export class PinStore {
  readonly #folder: string;

  constructor(folder: string) {
    this.#folder = folder;
  }

  #file(id: string): string {
    if (!isUuid(id)) throw new Error('a pinned answer needs an id');

    return join(this.#folder, `${id.toLowerCase()}${FILE_EXTENSION}`);
  }

  /** Null for one that isn't known, or whose file is damaged. */
  async get(id: string): Promise<StoredPin | null> {
    try {
      const stored: unknown = JSON.parse(await readFile(this.#file(id), 'utf8'));
      return isStoredPin(stored) ? stored : null;
    } catch {
      return null;
    }
  }

  /** Newest first. */
  async all(): Promise<StoredPin[]> {
    const names = await readdir(this.#folder).catch(() => []);
    const ids = names
      .filter((name) => name.endsWith(FILE_EXTENSION))
      .map((name) => name.slice(0, -FILE_EXTENSION.length));
    const pins = await Promise.all(ids.filter(isUuid).map((id) => this.get(id)));
    return pins.filter((pin) => pin !== null).toSorted((first, second) => second.pinnedAt - first.pinnedAt);
  }

  save(pin: StoredPin): Promise<void> {
    return writeFileAtomic(this.#file(pin.id), `${JSON.stringify(pin)}\n`);
  }

  async remove(id: string): Promise<void> {
    await unlink(this.#file(id)).catch(() => undefined);
  }
}

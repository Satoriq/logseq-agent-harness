import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isRecord } from '../../../../core/src/shared/guards.ts';
import { writeFileAtomic } from '../../configuration/orchestrator-configuration/index.ts';

/** One part of an imported file: its block, and a fingerprint of the text that was put there. */
export type ImportedPart = { uuid: string; fingerprint: string };

export function fingerprint(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function isPart(value: unknown): value is ImportedPart {
  return isRecord(value) && typeof value.uuid === 'string' && typeof value.fingerprint === 'string';
}

/**
 * Which blocks came from an imported file. When the file is imported again, only those can be replaced, and
 * only while nobody changed them: what the user wrote stays. The file holds ids and fingerprints, no text.
 */
export class ImportLedger {
  readonly #file: string;
  #writes: Promise<unknown> = Promise.resolve();

  constructor(file: string) {
    this.#file = file;
  }

  /** Null for something that was not imported, or by an Orchestrator whose data is gone. */
  async parts(itemUuid: string): Promise<ImportedPart[] | null> {
    const parts = (await this.#read())[itemUuid.toLowerCase()];
    return Array.isArray(parts) ? parts.filter(isPart) : null;
  }

  async save(itemUuid: string, parts: readonly ImportedPart[]): Promise<void> {
    const write = async (): Promise<void> => {
      const items = { ...(await this.#read()), [itemUuid.toLowerCase()]: parts };
      await writeFileAtomic(this.#file, `${JSON.stringify(items)}\n`);
    };

    const pending = this.#writes.then(write, write);
    this.#writes = pending.catch(() => undefined);
    await pending;
  }

  /** A missing or damaged file means that nothing is known, so nothing would be replaced. */
  async #read(): Promise<Record<string, unknown>> {
    try {
      const parsed: unknown = JSON.parse(await readFile(this.#file, 'utf8'));
      return isRecord(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
}

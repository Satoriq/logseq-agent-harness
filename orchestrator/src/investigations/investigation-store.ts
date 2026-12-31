import { readdir, readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { isRecord, isUuid } from '../../../core/src/shared/guards.ts';
import { writeFileAtomic } from '../configuration/orchestrator-configuration/index.ts';
import type { StoredInvestigation } from './investigation-types.ts';

const FILE_EXTENSION = '.json';
const LIST_NAMES = ['read', 'hypotheses', 'findings'] as const satisfies readonly (keyof StoredInvestigation)[];
const ID_NAMES = [
  'uuid',
  'project',
  'notesUuid',
  'statusUuid',
  'hypothesesUuid',
  'findingsUuid',
] as const satisfies readonly (keyof StoredInvestigation)[];

function isStored(value: unknown): value is StoredInvestigation {
  return (
    isRecord(value) &&
    value.version === 1 &&
    typeof value.graph === 'string' &&
    LIST_NAMES.every((name) => Array.isArray(value[name])) &&
    ID_NAMES.every((name) => typeof value[name] === 'string')
  );
}

/** One file for each investigation, so a crash while one is saved can't damage another. */
export class InvestigationStore {
  readonly #folder: string;

  constructor(folder: string) {
    this.#folder = folder;
  }

  #file(uuid: string): string {
    if (!isUuid(uuid)) throw new Error('an investigation needs the id of its block');

    return join(this.#folder, `${uuid.toLowerCase()}${FILE_EXTENSION}`);
  }

  /** Null for one that isn't known, or whose file is damaged. Its blocks stay in the graph. */
  async get(uuid: string): Promise<StoredInvestigation | null> {
    try {
      const stored: unknown = JSON.parse(await readFile(this.#file(uuid), 'utf8'));
      return isStored(stored) ? stored : null;
    } catch {
      return null;
    }
  }

  /** The notes that single answers, hypotheses and findings rest on, by their block. Null without a record. */
  async writtenFrom(uuid: string): Promise<ReadonlyMap<string, readonly string[]> | null> {
    const stored = await this.get(uuid);
    if (!stored) return null;

    // A finding is known here too, for when its quote was changed or deleted.
    const findings = stored.findings.map(({ uuid: block, source }) => ({ uuid: block, from: [source] }));
    const written = [...findings, ...stored.hypotheses, ...(stored.answers ?? [])];
    return new Map(written.flatMap(({ uuid: block, from }) => (from ? [[block, from] as const] : [])));
  }

  async all(): Promise<StoredInvestigation[]> {
    const names = await readdir(this.#folder).catch(() => []);
    const ids = names
      .filter((name) => name.endsWith(FILE_EXTENSION))
      .map((name) => name.slice(0, -FILE_EXTENSION.length));
    const stored = await Promise.all(ids.filter(isUuid).map((uuid) => this.get(uuid)));
    return stored.filter((entry) => entry !== null);
  }

  async save(stored: StoredInvestigation): Promise<void> {
    await writeFileAtomic(this.#file(stored.uuid), `${JSON.stringify(stored)}\n`);
  }

  async remove(uuid: string): Promise<void> {
    await unlink(this.#file(uuid)).catch(() => undefined);
  }
}

import { readFile } from 'node:fs/promises';
import type { ModelChoice } from '../../../core/src/contracts/orchestrator-settings.ts';
import { isRecord } from '../../../core/src/shared/guards.ts';
import { writeFileAtomic } from '../configuration/orchestrator-configuration/index.ts';
import type { Locality } from '../policy/privacy-policy/index.ts';

/** What is known about one summary: ids and fingerprints, no text. */
export type SummaryEntry = {
  /** Its block. Null when there was nothing worth writing. */
  block: string | null;
  /** Fingerprint of what it was made from, as a model of this locality saw it. */
  source: string;
  locality: Locality;
  /** Fingerprint of the lines as they were written, to notice changes by the user. */
  written: string;
};
export type GraphSummaries = {
  /** By period, "2026-W51" or "2026-12". */
  entries: Record<string, SummaryEntry>;
  daily: ModelChoice | null;
  checkedAt: number;
};

const NOTHING: GraphSummaries = { entries: {}, daily: null, checkedAt: 0 };

function isGraphSummaries(value: unknown): value is GraphSummaries {
  return isRecord(value) && isRecord(value.entries) && typeof value.checkedAt === 'number';
}

export class SummaryStore {
  readonly #file: string;
  #writes: Promise<unknown> = Promise.resolve();

  constructor(file: string) {
    this.#file = file;
  }

  async get(graph: string): Promise<GraphSummaries> {
    const stored = (await this.#read())[graph];
    return isGraphSummaries(stored) ? stored : NOTHING;
  }

  async change(graph: string, edit: (known: GraphSummaries) => GraphSummaries): Promise<void> {
    const write = async (): Promise<void> => {
      const graphs = { ...(await this.#read()), [graph]: edit(await this.get(graph)) };
      await writeFileAtomic(this.#file, `${JSON.stringify(graphs)}\n`);
    };

    const pending = this.#writes.then(write, write);
    this.#writes = pending.catch(() => undefined);
    await pending;
  }

  setEntry(graph: string, key: string, entry: SummaryEntry): Promise<void> {
    return this.change(graph, (known) => ({ ...known, entries: { ...known.entries, [key]: entry } }));
  }

  /** A missing or damaged file means that nothing is known. The summaries in the graph stay. */
  async #read(): Promise<Record<string, unknown>> {
    try {
      const parsed: unknown = JSON.parse(await readFile(this.#file, 'utf8'));
      return isRecord(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
}

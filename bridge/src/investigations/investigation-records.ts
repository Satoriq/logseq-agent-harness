import type { InvestigationSummary } from '../../../core/src/contracts/investigations.ts';
import { chainOf } from '../../../core/src/graph/graph-entities.ts';
import type { GNode } from '../../../core/src/graph/graph-entities.ts';
import { userCall } from '../tools/graph-write-tools/user-call.ts';
import type { WriteToolDeps } from '../tools/graph-write-tools/index.ts';
import type { InvestigationStore } from './investigation-store.ts';
import type { StoredInvestigation } from './investigation-types.ts';

type RecordDeps = Pick<WriteToolDeps, 'reader' | 'ensureGraph' | 'graph'>;

/** Investigations whose question is still in the graph. The file of a deleted one goes too. */
export async function investigationsOf(
  dependencies: RecordDeps,
  store: InvestigationStore,
  project: string,
): Promise<{ stored: StoredInvestigation; block: GNode }[]> {
  await dependencies.ensureGraph();
  const all = await store.all();
  const mine = all.filter((stored) => stored.graph === dependencies.graph && stored.project === project.toLowerCase());
  if (mine.length === 0) return [];

  const blocks = await dependencies.reader.byUuids(mine.map(({ uuid }) => uuid));
  const byUuid = new Map(blocks.map((block) => [block.uuid?.toLowerCase(), block]));
  const known: { stored: StoredInvestigation; block: GNode }[] = [];

  for (const stored of mine) {
    const block = byUuid.get(stored.uuid);
    // An open block has a page. One in the recycle bin is as good as gone.
    if (block && chainOf(block).length > 0) known.push({ stored, block });
    else await store.remove(stored.uuid);
  }

  return known.toSorted((first, second) => (second.block.createdAt ?? 0) - (first.block.createdAt ?? 0));
}

export function summaryOf(stored: StoredInvestigation, block: GNode): InvestigationSummary {
  return {
    ...{ uuid: stored.uuid, question: block.title, state: stored.isAnswered ? 'done' : 'stopped' },
    ...{ read: Math.min(stored.read.length, stored.total), total: stored.total, findings: stored.findings.length },
  };
}

/** The project is not a project any more. What was found stays on its page. */
export async function forgetProject(store: InvestigationStore, project: string): Promise<void> {
  for (const stored of await store.all()) {
    if (stored.project === project.toLowerCase()) await store.remove(stored.uuid);
  }
}

function quoting(stored: StoredInvestigation, uuids: ReadonlySet<string>) {
  return stored.findings.filter(({ source }) => uuids.has(source));
}

/** For "Forget": what investigations took from a note goes with it. */
export function findingsOf(dependencies: WriteToolDeps, store: InvestigationStore) {
  return {
    count: async (uuids: readonly string[]): Promise<number> => {
      const wanted = new Set(uuids);
      return (await store.all()).reduce((count, stored) => count + quoting(stored, wanted).length, 0);
    },
    drop: async (uuids: readonly string[]): Promise<void> => {
      const wanted = new Set(uuids);

      for (const stored of await store.all()) {
        const gone = quoting(stored, wanted);
        if (gone.length === 0 || stored.graph !== dependencies.graph) continue;

        const { writer, notes } = await userCall(dependencies, { project: stored.project });
        const blocks = await notes.reader.byUuids(gone.map(({ uuid }) => uuid));
        for (const { uuid } of blocks) if (uuid) await writer.apply(['remove', 'block'], { uuid });

        await store.save({ ...stored, findings: stored.findings.filter((finding) => !gone.includes(finding)) });
      }
    },
  };
}

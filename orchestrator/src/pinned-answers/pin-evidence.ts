import type { PinFlag } from '../../../core/src/contracts/pinned-answers.ts';
import { chainOf } from '../../../core/src/graph/graph-entities.ts';
import type { GNode } from '../../../core/src/graph/graph-entities.ts';
import { GraphReadCollector } from '../../../core/src/tools/graph-read-rendering.ts';
import type { NoteDeps } from '../investigations/note-list.ts';
import type { Locality } from '../policy/privacy-policy/index.ts';
import { fingerprint } from '../tools/graph-write-tools/import-ledger.ts';
import type { StoredSentence } from './pin-store.ts';

/** The notes behind a pinned answer, as they are in the graph now. */

export type Evidence = ReadonlyMap<string, { node: GNode; fingerprint: string }>;

/** By id. The text of a note is its own and that of the blocks right under it, where the facts often are. */
export async function readEvidence(reader: NoteDeps['reader'], uuids: readonly string[]): Promise<Evidence> {
  if (uuids.length === 0) return new Map();

  const nodes = await reader.byUuids([...new Set(uuids)]);
  const children = nodes.length === 0 ? [] : await reader.childBlocks(nodes.map(({ id }) => id));
  return new Map(
    nodes.flatMap((node) => {
      if (node.uuid === null) return [];

      const under = children
        .filter(({ parentId }) => parentId === node.id)
        .map(({ title }) => title)
        .toSorted();
      return [
        [node.uuid.toLowerCase(), { node, fingerprint: fingerprint(JSON.stringify([node.title, under])) }] as const,
      ];
    }),
  );
}

export function sourceFlags({ sources }: StoredSentence, evidence: Evidence): PinFlag[] {
  return sources.flatMap(({ uuid, fingerprint: known }): PinFlag[] => {
    const now = evidence.get(uuid);
    if (!now) return [{ kind: 'gone', note: uuid }];

    return now.fingerprint === known ? [] : [{ kind: 'changed', note: uuid }];
  });
}

/** A sentence can repeat its sources, so it goes back to a model only while that may read all of them. */
export function readableSentences(
  { policy }: Pick<NoteDeps, 'policy'>,
  { sentences, evidence, locality }: { sentences: readonly StoredSentence[]; evidence: Evidence; locality: Locality },
): { sentence: StoredSentence; index: number }[] {
  const collector = new GraphReadCollector(policy, locality);

  const canRead = (uuid: string): boolean => {
    const node = evidence.get(uuid)?.node;
    // What a deleted note was marked with is unknown, as in the privacy policy.
    return node ? collector.canOpen(node, chainOf(node)) : locality === 'local';
  };

  return sentences.flatMap((sentence, index) =>
    sentence.sources.every(({ uuid }) => canRead(uuid)) ? [{ sentence, index }] : [],
  );
}

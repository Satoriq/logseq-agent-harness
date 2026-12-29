import type { GNode } from '../../../../core/src/graph/graph-entities.ts';
import type { BannedTerm } from '../../../../core/src/policy/banned-words.ts';
import type { Locality } from '../../../../core/src/policy/privacy-policy.ts';
import type { RagChunk } from '../../../../core/src/rag/rag-chunker.ts';
import type { IndexedContent } from './index.ts';
import { permittedChunk } from './live-chunks.ts';
import type { PrivacyChunkers } from './privacy-chunkers.ts';

export type VectorView = Locality | 'both';
export type IndexedChunk = RagChunk & { view: VectorView };

/** Render independently. A private child or link can change a public parent's embedding. */
export async function vectorViews(
  blocks: GNode[],
  chunkers: PrivacyChunkers,
  { banned, content }: { banned: readonly BannedTerm[]; content: IndexedContent | undefined },
): Promise<IndexedChunk[]> {
  const fragments = new Map<string, IndexedChunk>();

  for (const view of ['local', 'cloud'] as const) {
    const rendered = await chunkers[view].chunks(blocks);
    const allowed = rendered.filter((chunk) => permittedChunk(chunk, banned));

    for (const chunk of content?.select(blocks, allowed) ?? allowed) {
      // Picture hashes identify files, so include the source even for identical files.
      const key = `${chunk.sourceUuid}:${chunk.sourceHash}`;
      const previous = fragments.get(key);
      if (previous && previous.view !== view && previous.text === chunk.text) previous.view = 'both';
      else fragments.set(key, { ...chunk, view });
    }
  }

  return [...fragments.values()];
}

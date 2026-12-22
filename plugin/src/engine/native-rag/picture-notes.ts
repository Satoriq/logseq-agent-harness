import type { GNode } from '../../../../core/src/graph/graph-entities.ts';
import type { RagChunk } from '../../../../core/src/rag/rag-chunker.ts';
import type { SdkGraphPort } from '../sdk-graph/index.ts';
import type { IndexedContent } from './index.ts';
import { sha256Hex } from './text-hash.ts';

/** Which blocks the picture index covers: images saved in the graph, by the file each one shows. */

const PICTURE_MEDIA_TYPES: ReadonlyMap<string, string> = new Map([
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['webp', 'image/webp'],
  ['gif', 'image/gif'],
]);

export function pictureMediaType(path: string): string | undefined {
  return PICTURE_MEDIA_TYPES.get(path.slice(path.lastIndexOf('.') + 1).toLowerCase());
}

/** The picture's file inside the graph folder, or undefined for any other block. */
function pictureFile({ uuid, assetType }: GNode): string | undefined {
  if (!uuid || !assetType || !PICTURE_MEDIA_TYPES.has(assetType.toLowerCase())) return undefined;

  return `assets/${uuid}.${assetType}`;
}

/**
 * One fragment per picture among chunks that already passed the privacy filter. Its text is the file's
 * path, which the picture embedder opens; its hash depends only on the file, so editing the notes around
 * a picture never embeds it again.
 */
export function pictureChunks(blocks: readonly GNode[], chunks: readonly RagChunk[]): RagChunk[] {
  const files = new Map(blocks.map((block) => [block.uuid?.toLowerCase(), pictureFile(block)]));
  return chunks.flatMap((chunk) => {
    const file = files.get(chunk.sourceUuid);
    return file === undefined || chunk.ordinal > 0 ? [] : [{ ...chunk, text: file, sourceHash: sha256Hex(file) }];
  });
}

export function pictureContent(graph: Pick<SdkGraphPort, 'pageIdsWithAssets'>): IndexedContent {
  return {
    pageIds: () => graph.pageIdsWithAssets([...PICTURE_MEDIA_TYPES.keys()]),
    select: pictureChunks,
  };
}

import type { PictureInput } from '../../engine/gpu/picture-input.ts';
import { MAX_PICTURE_BYTES } from '../../engine/gpu/picture-input.ts';
import { pictureMediaType } from '../../../../core/src/graph/picture-block.ts';

/** A picture saved in the open graph, or null when its file is missing, too large or of another type. */
export async function readGraphPicture(path: string): Promise<PictureInput | null> {
  const mediaType = pictureMediaType(path);
  if (mediaType === undefined) return null;

  // Logseq rejects the request when the file is not on this Mac, for example before a sync finished.
  const response = await fetch(await logseq.Assets.makeUrl(path)).catch(() => null);
  if (!response?.ok) return null;

  const file = await response.blob();
  return file.size === 0 || file.size > MAX_PICTURE_BYTES ? null : { mediaType, data: await file.arrayBuffer() };
}

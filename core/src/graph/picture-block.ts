import type { GNode } from './graph-entities-types.ts';

/** Which blocks are pictures: images saved in the graph, each named after its own block. */

export const PICTURE_MEDIA_TYPES: ReadonlyMap<string, string> = new Map([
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
export function pictureFile({ uuid, assetType }: Pick<GNode, 'uuid' | 'assetType'>): string | undefined {
  if (!uuid || !assetType || !PICTURE_MEDIA_TYPES.has(assetType.toLowerCase())) return undefined;

  return `assets/${uuid}.${assetType}`;
}

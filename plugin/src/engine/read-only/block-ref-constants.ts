/** A block's short name for one turn, such as b2. get_page shows it after the block, and the write tools take it back. */
export function blockRefMark(reference: string): string {
  return `[ref:${reference}]`;
}

export const BLOCK_REF_DESCRIPTION = 'The [ref:...] of a block from get_page in this turn, e.g. "b2"';
export const BLOCK_REFS_DESCRIPTION = 'The [ref:...] of blocks from get_page in this turn, e.g. ["b2","b5"]';

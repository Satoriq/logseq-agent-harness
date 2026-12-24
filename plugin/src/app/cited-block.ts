import type { GNode } from '../../../core/src/graph/graph-entities.ts';
import { truncate } from '../../../core/src/shared/text-format.ts';
import { WHITESPACE_RUN } from '../../../core/src/shared/text-patterns.ts';
import type { CitedBlockPlace } from '../contracts/plugin-contracts.ts';
import { activeGraph } from './logseq-own-pages.ts';

const MAX_LABEL_CHARS = 90;
const PLACE_SEPARATOR = ' · ';

function pageOf(block: GNode): GNode | null {
  let node = block.parent;
  while (node?.parent) node = node.parent;

  return node;
}

/** The label is for the user's own eyes only, so no privacy rule applies to it. */
export function citedPlace(block: GNode): CitedBlockPlace | null {
  if (!block.uuid) return null;

  const isNested = block.parentId !== null && block.parentId !== block.pageId;
  const text = truncate(block.title.replace(WHITESPACE_RUN, ' ').trim(), MAX_LABEL_CHARS);
  return {
    openUuid: isNested ? (block.parent?.uuid ?? block.uuid) : block.uuid,
    label: [text, pageOf(block)?.title].filter(Boolean).join(PLACE_SEPARATOR),
  };
}

export async function citedBlock(uuid: string): Promise<CitedBlockPlace | null> {
  const graph = await activeGraph();
  const [block] = await graph.byUuids([uuid]);
  return block ? citedPlace(block) : null;
}

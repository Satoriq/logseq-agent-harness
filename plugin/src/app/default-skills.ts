import { SKILLS_PAGE } from '../../../core/src/contracts/skills.ts';
import type { GNode } from '../../../core/src/graph/graph-entities.ts';
import { missingBundledSkills } from '../../../core/src/skills/bundled-skills.ts';
import type { BundledSkill } from '../../../core/src/skills/bundled-skills.ts';
import { listSkills } from '../../../core/src/skills/skill-page.ts';
import { buildTree } from '../../../core/src/tools/graph-read-rendering.ts';
import type { SdkGraphPort } from '../engine/sdk-graph/index.ts';
import type { SdkBatchBlock } from '../engine/sdk-insert-writer/types.ts';
import { logseqWriteEditors } from './logseq-write-editors.ts';

/** What earlier versions wrote as examples: the block, then the blocks under it. One that was changed is the user's. */
const RETIRED_EXAMPLES: readonly (readonly string[])[] = [
  [
    'Meeting notes to tasks\nTurns rough meeting notes into decisions and tasks',
    'Use the notes in my message. If there are none, use the current page.',
    'List the decisions first, one line each.',
    'Then list the tasks. Name who does each one and by when, if the notes say so.',
    'Do not invent people or dates. List what is unclear as questions at the end.',
  ],
  [
    'Plain words\nRewrites a text so it is short and easy to read',
    'Rewrite the text in my message in short sentences and everyday words.',
    'Keep its language, meaning, names, numbers and links.',
    'Reply with the new text only.',
  ],
];

type PageBlocks = { tops: readonly GNode[]; retired: readonly GNode[] };

/** A line of text for one block with everything under it, to compare it with an example word for word. */
function wholeText(block: GNode, children: ReadonlyMap<number, readonly GNode[]>): string[] {
  return [block.title ?? '', ...(children.get(block.id) ?? []).flatMap((child) => wholeText(child, children))];
}

async function readPage(graph: SdkGraphPort, page: GNode): Promise<PageBlocks> {
  const { children } = buildTree(page, await graph.pageBlocks(page.id));
  const tops = children.get(page.id) ?? [];
  const examples = new Set(RETIRED_EXAMPLES.map((lines) => JSON.stringify(lines)));
  return { tops, retired: tops.filter((block) => examples.has(JSON.stringify(wholeText(block, children)))) };
}

function skillBlock({ name, description, instructions }: BundledSkill): SdkBatchBlock {
  return { content: `${name}\n${description}`, children: instructions.map((content) => ({ content })) };
}

/**
 * Puts the bundled skills on the user's page, where they can be read and changed. A skill of the same name is the
 * user's own and stays. Untouched examples of earlier versions go. Running it again changes nothing.
 */
export async function addDefaultSkills(graph: SdkGraphPort): Promise<void> {
  const page = await graph.pageByTitle(SKILLS_PAGE);
  if (!page?.uuid) return;

  const { tops, retired } = await readPage(graph, page);
  const retiredUuids = new Set(retired.map(({ uuid }) => uuid));
  const listed = (await listSkills(graph)) ?? [];
  const missing = missingBundledSkills(listed.filter(({ uuid }) => !retiredUuids.has(uuid)));
  const last = tops.at(-1)?.uuid;

  if (missing.length > 0) {
    const place = last ? ({ sibling: true } as const) : ({ sibling: false } as const);
    await logseqWriteEditors.editor.insertBatchBlock(last ?? page.uuid, missing.map(skillBlock), place);
  }

  // Last, so that a failure before this leaves the old skill in place.
  for (const { uuid } of retired) if (uuid) await logseqWriteEditors.blockEditor.removeBlock(uuid);
}

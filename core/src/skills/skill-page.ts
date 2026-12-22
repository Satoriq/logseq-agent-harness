import { researchSkill } from './research-skills.ts';
import { MAX_SKILL_CHARACTERS, SKILLS_PAGE } from '../contracts/skills.ts';
import type { SkillRef, SkillSummary } from '../contracts/skills.ts';
import type { GNode } from '../graph/graph-entities.ts';
import type { PageReader } from '../graph/whole-pages.ts';
import type { Locality } from '../policy/privacy-policy.ts';
import { truncate } from '../shared/text-format.ts';
import { blockLines, blockName, NOTHING_HIDDEN, outlineText } from '../tools/block-text.ts';
import type { HiddenReferences } from '../tools/block-text.ts';
import type { GraphBlockTree, ReadToolDeps } from '../tools/graph-read-contracts.ts';
import { guardedRead } from '../tools/graph-read-guard.ts';
import { buildTree, GraphReadCollector, hiddenRefTargets, visibleOutline } from '../tools/graph-read-rendering.ts';
import type { OutlineItem } from '../tools/graph-read-rendering.ts';
import { SKILL_ERROR } from './skill-constants.ts';

const MAX_NAME_CHARS = 80;
const MAX_DESCRIPTION_CHARS = 200;

/** A picked skill that can't be sent as it is. The message is for the user. */
export class SkillError extends Error {}

export type SkillRequest = { uuids: readonly string[]; locality: Locality };
export type PickedSkills = {
  skills: SkillRef[];
  /** The skills as one model may read them, not yet checked for banned words. */
  text: string;
  sentUuids: string[];
  /** Blocks left out because this model may not see them. */
  hiddenCount: number;
};

export type SkillPageReader = Pick<PageReader, 'pageByTitle' | 'pageBlocks'>;
type SkillPage = { tree: GraphBlockTree; blocks: GNode[] };
type SkillOutline = { block: GNode; items: OutlineItem[] };

/** Only a named top-level block of this page is a skill, so no other note can be used as one. */
async function readSkillPage(reader: SkillPageReader): Promise<SkillPage | null> {
  const page = await reader.pageByTitle(SKILLS_PAGE);
  if (!page) return null;

  const tree = buildTree(page, await reader.pageBlocks(page.id));
  const topBlocks = tree.children.get(page.id) ?? [];
  return { tree, blocks: topBlocks.filter((block) => blockName(block, NOTHING_HIDDEN) !== '') };
}

/** What the list shows under a name: the next line of the block, or the first block under it. */
function descriptionOf(block: GNode, { children }: GraphBlockTree): string {
  const [, secondLine = ''] = blockLines(block, NOTHING_HIDDEN);
  const [firstChild] = children.get(block.id) ?? [];
  return secondLine || (firstChild ? (blockLines(firstChild, NOTHING_HIDDEN)[0] ?? '') : '');
}

/** The user's own list, in page order. It is for the panel only: nothing here goes to a model. */
export async function listSkills(reader: SkillPageReader): Promise<SkillSummary[] | null> {
  const page = await readSkillPage(reader);
  if (!page) return null;

  return page.blocks.map((block) => ({
    uuid: block.uuid as string,
    name: truncate(blockName(block, NOTHING_HIDDEN), MAX_NAME_CHARS),
    description: truncate(descriptionOf(block, page.tree), MAX_DESCRIPTION_CHARS),
  }));
}

function outlineOf(page: SkillPage | null, uuid: string, collector: GraphReadCollector): SkillOutline {
  const block = page?.blocks.find((candidate) => candidate.uuid?.toLowerCase() === uuid.toLowerCase());
  if (!page || !block) throw new SkillError(SKILL_ERROR.missing);

  if (!collector.isVisible(block, [page.tree.page])) {
    throw new SkillError(SKILL_ERROR.hidden(blockName(block, NOTHING_HIDDEN), collector.locality));
  }

  collector.markSent(block);
  const root = { id: block.id, chain: [block, page.tree.page], maxDepth: Number.POSITIVE_INFINITY };
  return { block, items: visibleOutline(page.tree, root, collector) };
}

function skillText({ block, items }: SkillOutline, hidden: HiddenReferences): string {
  const [, ...details] = blockLines(block, hidden);
  return [`# ${blockName(block, hidden)}`, ...details, ...items.map((item) => outlineText(item, hidden))].join('\n');
}

/**
 * Reads the picked skills again, as one model may see them. A model follows a skill, so this takes ids only
 * and accepts only bundled skills or top-level skills on the user's page.
 */
export function readSkills(
  dependencies: ReadToolDeps & { skillPage?: SkillPageReader },
  { uuids, locality }: SkillRequest,
): Promise<PickedSkills> {
  return guardedRead(dependencies, async () => {
    const custom = uuids.filter((uuid) => !researchSkill(uuid));
    const page = custom.length ? await readSkillPage(dependencies.skillPage ?? dependencies.reader) : null;
    const collector = new GraphReadCollector(dependencies.policy, locality);
    const outlines = custom.map((uuid) => outlineOf(page, uuid, collector));
    const nodes = outlines.flatMap(({ block, items }) => [block, ...items.map((item) => item.node)]);
    const hidden = await hiddenRefTargets(dependencies, collector, nodes);
    const resolved = outlines.map((outline) => ({
      uuid: outline.block.uuid as string,
      name: truncate(blockName(outline.block, hidden), MAX_NAME_CHARS),
      text: skillText(outline, hidden),
    }));
    const picked = uuids.map((uuid) => {
      const builtin = researchSkill(uuid);

      if (builtin) {
        return { uuid: builtin.uuid, name: builtin.name, text: `# ${builtin.name}\n${builtin.instructions}` };
      }

      const skill = resolved.shift();
      if (!skill) throw new SkillError(SKILL_ERROR.missing);

      return skill;
    });
    const text = picked.map((skill) => skill.text).join('\n\n');
    if (text.length > MAX_SKILL_CHARACTERS) throw new SkillError(SKILL_ERROR.tooLong(text.length));

    return {
      skills: picked.map(({ uuid, name }) => ({ uuid, name })),
      text,
      sentUuids: [...collector.sent],
      hiddenCount: collector.hidden,
    };
  });
}

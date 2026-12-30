import { SKILLS_PAGE } from '../../../core/src/contracts/skills.ts';
import type { NewSkill } from '../../../core/src/contracts/skills.ts';
import { wholePages } from '../../../core/src/graph/whole-pages.ts';
import { listSkills } from '../../../core/src/skills/skill-page.ts';
import type { SkillsPort } from '../chat/skill-picker/types.ts';
import type { SdkGraphPort } from '../engine/sdk-graph/index.ts';
import { addDefaultSkills } from './default-skills.ts';
import { logseqEditor } from './logseq-editor-port.ts';
import { activeGraph, ensureOwnPage } from './logseq-own-pages.ts';

const NOT_ADDED = 'Logseq did not add the skill.';
const LIST_MARK = /^\s*[-*]\s+/u;

async function isEmptyPage(graph: SdkGraphPort): Promise<boolean> {
  const page = await graph.pageByTitle(SKILLS_PAGE);
  return page !== null && (await graph.pageBlocks(page.id)).length === 0;
}

/** The user's page, made with the bundled skills when the graph has none. Answers with its id. */
export async function makeSkillsPage(): Promise<string> {
  const graph = await activeGraph();
  // The page can have been made since the panel last looked, or come back from the recycle bin.
  const { uuid, isNew } = await ensureOwnPage(graph, SKILLS_PAGE);

  // A page that was only slow to load keeps its own skills.
  if (isNew && (await isEmptyPage(graph))) await addDefaultSkills(graph);

  return uuid;
}

/** Lines of the user's text as blocks. The marks of a pasted list would show twice. */
export function instructionLines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.replace(LIST_MARK, '').trim())
    .filter((line) => line !== '');
}

async function addSkill({ name, description, instructions }: NewSkill): Promise<void> {
  const page = await makeSkillsPage();
  const title = [name, description].filter((line) => line !== '').join('\n');
  const skill = await logseq.Editor.appendBlockInPage(page, title);
  if (!skill) throw new Error(NOT_ADDED);

  try {
    let previous: string | null = null;

    for (const line of instructionLines(instructions)) {
      const block: { uuid: string } | null = await logseq.Editor.insertBlock(previous ?? skill.uuid, line, {
        sibling: previous !== null,
      });
      if (!block) throw new Error(NOT_ADDED);

      previous = block.uuid;
    }
  } catch (error) {
    // Half a skill would be followed as if it were whole.
    await logseq.Editor.removeBlock(skill.uuid);
    throw error;
  }
}

/** The "AI skills" page of the open graph, for the + menu. */
export const logseqSkills: SkillsPort = {
  list: async () => listSkills(wholePages(await activeGraph())),
  openPage: () => logseqEditor.openPage(SKILLS_PAGE),
  add: addSkill,
};

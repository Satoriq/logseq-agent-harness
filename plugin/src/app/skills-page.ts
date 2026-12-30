import { SKILLS_PAGE } from '../../../core/src/contracts/skills.ts';
import { createLogger } from '../shared/logger.ts';
import { activeGraphName, currentSettings } from './logseq-host.ts';
import { addDefaultSkills } from './default-skills.ts';
import { activeGraph } from './logseq-own-pages.ts';
import { makeSkillsPage } from './logseq-skills.ts';
import { logseqWriteEditors } from './logseq-write-editors.ts';

const log = createLogger('skills');
/** Graphs opened within the same moment must not each write the list. */
let running: Promise<void> = Promise.resolve();

async function ensureOnce(): Promise<void> {
  const graph = await activeGraphName();
  const { skillsPageGraphs: made = [], defaultSkillGraphs: done = [] } = currentSettings();
  if (graph === null || done.includes(graph)) return;

  // The user deleted it before: that is an answer too.
  const isDeleted = await logseqWriteEditors.pageEditor.isInRecycleBin(SKILLS_PAGE);

  if (!isDeleted) {
    if (!made.includes(graph)) await makeSkillsPage();

    await addDefaultSkills(await activeGraph());
  }

  if ((await activeGraphName()) !== graph) return;

  logseq.updateSettings({ skillsPageGraphs: [...new Set([...made, graph])], defaultSkillGraphs: [...done, graph] });
}

/**
 * Makes the page "AI skills" and puts the bundled skills on it, once in every graph the plugin is used in. A page or
 * a skill that the user deletes stays deleted.
 */
export function ensureSkillsPage(): void {
  running = running.then(ensureOnce).catch((error: unknown) => {
    // Nothing is lost: the next start of the plugin tries again.
    log.info('skills page not made', { error: String(error) });
  });
}

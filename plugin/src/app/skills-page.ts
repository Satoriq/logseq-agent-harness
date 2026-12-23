import { SKILLS_PAGE } from '../../../core/src/contracts/skills.ts';
import { createLogger } from '../shared/logger.ts';
import { activeGraphName, currentSettings } from './logseq-host.ts';
import { makeSkillsPage } from './logseq-skills.ts';
import { logseqWriteEditors } from './logseq-write-editors.ts';

const log = createLogger('skills');
/** Graphs opened within the same moment must not each write the list. */
let running: Promise<void> = Promise.resolve();

async function ensureOnce(): Promise<void> {
  const graph = await activeGraphName();
  const { skillsPageGraphs: done = [] } = currentSettings();
  if (graph === null || done.includes(graph)) return;

  // The user deleted it before: that is an answer too.
  const isDeleted = await logseqWriteEditors.pageEditor.isInRecycleBin(SKILLS_PAGE);
  if (!isDeleted) await makeSkillsPage();
  if ((await activeGraphName()) !== graph) return;

  logseq.updateSettings({ skillsPageGraphs: [...done, graph] });
}

/** Makes the page "AI skills" once in every graph the plugin is used in. A page the user deletes stays deleted. */
export function ensureSkillsPage(): void {
  running = running.then(ensureOnce).catch((error: unknown) => {
    // Nothing is lost: the next start of the plugin tries again.
    log.info('skills page not made', { error: String(error) });
  });
}

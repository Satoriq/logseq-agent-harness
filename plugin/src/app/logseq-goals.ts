import { GOALS_HEADINGS, GOALS_PAGE } from '../../../core/src/contracts/goals.ts';
import { activeGraph, ensureOwnPage } from './logseq-own-pages.ts';

/** Opens the page with the user's goals. The user's click makes it, with a heading for each part, when there is none. */
export async function openGoalsPage(): Promise<void> {
  const graph = await activeGraph();
  const { uuid, isNew } = await ensureOwnPage(graph, GOALS_PAGE);
  const page = isNew ? await graph.pageByTitle(GOALS_PAGE) : null;

  // A page that was only slow to load keeps its own text.
  if (page && (await graph.pageBlocks(page.id)).length === 0) {
    const headings = GOALS_HEADINGS.map((content) => ({ content }));
    await logseq.Editor.insertBatchBlock(uuid, headings, { sibling: false });
  }

  logseq.App.pushState('page', { name: GOALS_PAGE });
}

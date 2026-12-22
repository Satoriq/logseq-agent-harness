import { chainOf, isPage } from '../graph/graph-entities.ts';
import type { GNode } from '../graph/graph-entities.ts';
import type { PageReader } from '../graph/whole-pages.ts';
import { visibleTo } from '../policy/privacy-policy.ts';
import type { Locality, Policy } from '../policy/privacy-policy.ts';
import { listedProjects } from './project-page.ts';

export const PROJECT_READERS_WARNING =
  'Cloud models get this page with the messages of its project. Check that the new text has nothing private in it.';

/** True for the page of a project and the blocks on it: they go with the messages of its chats, without a search. */
export async function isOnProjectPage(reader: PageReader, note: GNode): Promise<boolean> {
  const pageId = isPage(note) ? note.id : note.pageId;
  const projects = (await listedProjects(reader)) ?? [];
  return projects.some(({ page }) => page.id === pageId);
}

/**
 * For the card of a change that can't be marked for local models only. A local model may have read private notes,
 * so the user checks what it writes where cloud models read.
 */
export async function projectReaderWarnings(
  { reader, policy }: { reader: PageReader; policy: Pick<Policy, 'evaluate'> },
  { notes, locality }: { notes: readonly GNode[]; locality: Locality },
): Promise<string[]> {
  if (locality !== 'local') return [];

  for (const note of notes) {
    const { visibility } = policy.evaluate({ node: note, chain: chainOf(note) });
    if (visibleTo(visibility, 'cloud') && (await isOnProjectPage(reader, note))) return [PROJECT_READERS_WARNING];
  }

  return [];
}

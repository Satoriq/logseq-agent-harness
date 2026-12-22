import type { GNode } from '../graph/graph-entities.ts';
import type { PageReader } from '../graph/whole-pages.ts';
import { isUnlisted, visibleTo } from '../policy/privacy-policy.ts';
import type { Policy } from '../policy/privacy-policy.ts';
import type { ProjectSection } from './project-brief.ts';
import { recordPageIds } from './project-members.ts';

/** Hidden from cloud models by a mark of the user, and not only missing from a Cloud list. */
export function isKeptFromCloud(policy: Policy, node: GNode, chain: GNode[]): boolean {
  const verdict = policy.evaluate({ node, chain });
  return !visibleTo(verdict.visibility, 'cloud') && !isUnlisted(verdict);
}

/**
 * Meetings and documents stand on pages of their own, which a mark on their heading doesn't reach. These are
 * the ones where the user marked the heading after the page was made, so that the panel can offer to mark them.
 */
export async function unmarkedPages(
  { reader, policy }: { reader: PageReader; policy: Policy },
  { page, sections }: { page: GNode; sections: readonly ProjectSection[] },
): Promise<string[]> {
  const marked = sections.filter(({ block }) => isKeptFromCloud(policy, block, [page]));
  const pages = await reader.byIds(recordPageIds(marked));
  return pages.filter((linked) => !isKeptFromCloud(policy, linked, [])).map(({ title }) => title);
}

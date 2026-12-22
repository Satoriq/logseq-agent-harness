import { lineUuids } from '../../../../core/src/projects/project-members.ts';
import { ProjectError } from '../../../../core/src/projects/project-page.ts';
import type { ProjectRef, ProjectScopes } from '../../../../core/src/projects/project-scopes.ts';
import type { SdkGraphPort } from '../sdk-graph/index.ts';
import type { SearchWithin } from './vector-store.ts';

/** Null for a project that is gone or hidden from this model: then nothing is found, not everything. */
export async function searchWithin(
  graph: SdkGraphPort,
  projects: ProjectScopes,
  project: ProjectRef,
): Promise<SearchWithin | null> {
  try {
    const members = await projects.members(project);
    return { pageIds: members.sets.pageIds, uuids: await lineUuids(graph, members) };
  } catch (error) {
    if (error instanceof ProjectError) return null;

    throw error;
  }
}

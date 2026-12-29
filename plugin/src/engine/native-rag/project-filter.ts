import { lineUuids, uuidsUnder } from '../../../../core/src/projects/project-members.ts';
import { isOnChatPage } from '../../../../core/src/rag/past-chat-notes.ts';
import { ProjectError } from '../../../../core/src/projects/project-page.ts';
import type { ProjectRef, ProjectScopes } from '../../../../core/src/projects/project-scopes.ts';
import type { SdkGraphPort } from '../sdk-graph/index.ts';
import type { SearchWithin } from './vector-store.ts';

/** Every block of these saved chats. An id of anything else adds nothing. */
export async function chatBlocks(graph: SdkGraphPort, roots: readonly string[]): Promise<ReadonlySet<string>> {
  if (roots.length === 0) return new Set();

  const nodes = await graph.byUuids([...roots]);
  return uuidsUnder(
    graph,
    nodes.filter(isOnChatPage).map(({ id }) => id),
  );
}

/** The project's notes and these chats. Null for a project that is gone or hidden from this model: then nothing is found, not everything. */
export async function searchWithin(
  graph: SdkGraphPort,
  projects: ProjectScopes,
  { chats, ...project }: ProjectRef & { chats: readonly string[] },
): Promise<SearchWithin | null> {
  try {
    const members = await projects.members(project);
    const [lines, messages] = await Promise.all([lineUuids(graph, members), chatBlocks(graph, chats)]);
    return { pageIds: members.sets.pageIds, uuids: new Set([...lines, ...messages]) };
  } catch (error) {
    if (error instanceof ProjectError) return null;

    throw error;
  }
}

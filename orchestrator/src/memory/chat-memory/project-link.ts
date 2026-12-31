import { PROJECT_HEADING } from '../../../../core/src/contracts/projects.ts';
import { listedProjects, mayUse } from '../../../../core/src/projects/project-page.ts';
import { GraphReadCollector } from '../../../../core/src/tools/graph-read-rendering.ts';
import { formatDate } from '../../../../core/src/graph/graph-entities.ts';
import { log } from '../../observability/orchestrator-logger/index.ts';
import { homeProjectPlace } from '../../tools/graph-write-tools/project-place.ts';
import { VisibleNotes } from '../../tools/graph-write-tools/visible-notes.ts';
import type { Archive } from './graph.ts';
import type { Entry, Scope } from './state.ts';

/** One line per saved chat under "AI conversations" of its project. Code adds it, never a model, so no card is shown. */

const TOOL = 'project_chat_link';

/** The chat's project, when the graph still lists it and the summarizer may know of it. */
export async function projectOfChat(
  { dependencies: { reader, policy } }: Archive,
  uuid: string | undefined,
  scope: Scope,
): Promise<{ uuid: string; name: string } | null> {
  if (uuid === undefined) return null;

  const collector = new GraphReadCollector(policy, scope);
  const projects = (await listedProjects(reader)) ?? [];
  const project = projects.find(({ page }) => page.uuid?.toLowerCase() === uuid.toLowerCase());
  return project && mayUse(project, collector) ? { uuid, name: project.page.title } : null;
}

async function record(archive: Archive, chatId: string, uuid: string): Promise<void> {
  await archive.dependencies.audit?.record({ kind: 'write', tool: TOOL, chatId, targetUuids: [uuid] });
}

/** Removes the line only while it still links to this chat: the user may have written something else there. */
export async function unlinkChat(archive: Archive, saved: Entry): Promise<void> {
  const entry = saved;
  const { line, root } = entry;
  delete entry.line;
  if (!line || !root) return;

  const [node] = await archive.dependencies.reader.byUuids([line.uuid]);
  if (!node?.title.toLowerCase().includes(root.toLowerCase())) return;

  const writer = await archive.guard();
  await writer.apply(['remove', 'block'], { uuid: line.uuid });
  await record(archive, entry.id, line.uuid);
}

async function addLine(archive: Archive, saved: Entry, project: string): Promise<void> {
  const entry = saved;
  const notes = new VisibleNotes(archive.dependencies, entry.local ? 'local' : 'cloud');
  const place = await homeProjectPlace(notes, { homeProject: project }, PROJECT_HEADING.conversations);
  if (!place || !entry.root) return;

  const writer = await archive.guard();
  const added = await writer.apply(['upsert', 'block'], {
    ...(await place.options(writer)),
    pos: 'first-child',
    content: `[[${entry.root}]] · ${formatDate(entry.at)}`,
  });
  const [uuid] = await writer.resultUuids(added);
  if (!uuid) return;

  entry.line = { uuid, project };
  await archive.journal.save();
  await record(archive, entry.id, uuid);
}

/** A line the user deleted stays deleted. A chat that moved to another project takes its line along. */
export async function linkChat(archive: Archive, saved: Entry, project: string | undefined): Promise<void> {
  const entry = saved;
  if (entry.line?.project === project) return;

  try {
    await unlinkChat(archive, entry);
    if (project !== undefined) await addLine(archive, entry, project);
  } catch {
    // The chat itself is saved. A hidden heading or a page that is gone must not fail that again and again.
    log.warn('Could not link a chat to its project');
  }
}

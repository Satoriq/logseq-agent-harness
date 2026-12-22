import { NEW_PROJECT_HEADINGS, PROJECTS_PAGE } from '../../../core/src/contracts/projects.ts';
import type { ProjectSummary } from '../../../core/src/contracts/projects.ts';
import { wholePages } from '../../../core/src/graph/whole-pages.ts';
import {
  canBeProject,
  listedProjects,
  listProjects,
  projectCandidate,
} from '../../../core/src/projects/project-page.ts';
import { PROJECT_APPS_TEXT } from '../chat/project-apps-dialog/project-apps-dialog-constants.ts';
import type { ProjectsPort } from '../chat/project-picker/types.ts';
import type { SdkGraphPort } from '../engine/sdk-graph/index.ts';
import type { BridgeClient } from '../transport/bridge-client/index.ts';
import { sharedRead } from '../shared/shared-read.ts';
import { currentBridgeClient } from './logseq-host.ts';
import { logseqEditor } from './logseq-editor-port.ts';
import { activeGraph, ensureOwnPage } from './logseq-own-pages.ts';
import { createNewPage, logseqWriteEditors } from './logseq-write-editors.ts';
import { newProjectName } from './new-project-name.ts';

const PAGE_ERROR = {
  listed: (name: string) => `“${name}” is a project already. Choose it from the list.`,
  taken: (name: string) => `There is a page “${name}” already. Open it, then use it as a project from this menu.`,
  reserved: (name: string) => `“${name}” is the name of another kind of page. Choose another name.`,
  deleted: (name: string) => `“${name}” is in Logseq's recycle bin. Restore it there, or choose another name.`,
  hasMore: `The line of this project on “${PROJECTS_PAGE}” has other notes under it. Remove the line there yourself.`,
  notListed: `The page could not be added to “${PROJECTS_PAGE}”. Add a link to it there yourself.`,
} as const;

/** Adds the project's line at the end of "AI Projects". `insertBatchBlock` would write a link to no page here. */
async function addToList(graph: SdkGraphPort, listPageUuid: string, { uuid }: ProjectSummary): Promise<void> {
  await logseq.Editor.appendBlockInPage(listPageUuid, `[[${uuid}]]`);
  const projects = await listProjects(wholePages(graph));
  if (!projects?.some((project) => project.uuid === uuid)) throw new Error(PAGE_ERROR.notListed);
}

/** A name such as "2026-12-22" gives a journal day, which must stay as it is. */
async function makePage(graph: SdkGraphPort, name: string): Promise<ProjectSummary> {
  const uuid = await createNewPage(name, { createFirstBlock: false });
  const [page] = await graph.byUuids([uuid]);
  if (!canBeProject(page) || page.title !== name) throw new Error(PAGE_ERROR.reserved(name));

  const headings = NEW_PROJECT_HEADINGS.map((content) => ({ content }));
  await logseqWriteEditors.editor.insertBatchBlock(uuid, headings, { sibling: false });
  return { uuid, name };
}

/** A new project never takes over a page that is there. The reason says what to do instead. */
async function assertFreeName(graph: SdkGraphPort, name: string): Promise<void> {
  const existing = await graph.pageByTitle(name);

  if (existing) {
    if (!canBeProject(existing)) throw new Error(PAGE_ERROR.reserved(name));

    const isListed = (await listProjects(wholePages(graph)))?.some(({ uuid }) => uuid === existing.uuid);
    throw new Error(isListed ? PAGE_ERROR.listed(name) : PAGE_ERROR.taken(name));
  }

  if (await logseqWriteEditors.pageEditor.isInRecycleBin(name)) throw new Error(PAGE_ERROR.deleted(name));
}

async function create(typedName: string): Promise<ProjectSummary> {
  const name = newProjectName(typedName);
  const graph = await activeGraph();
  await assertFreeName(graph, name);

  const { uuid: listPageUuid } = await ensureOwnPage(graph, PROJECTS_PAGE);
  const project = await makePage(graph, name);
  await addToList(graph, listPageUuid, project);
  logseqEditor.openBlock(project.uuid);
  return project;
}

async function adopt(page: ProjectSummary): Promise<ProjectSummary> {
  const graph = await activeGraph();
  const { uuid: listPageUuid } = await ensureOwnPage(graph, PROJECTS_PAGE);
  await addToList(graph, listPageUuid, page);
  return page;
}

async function candidate(): ReturnType<NonNullable<ProjectsPort['edit']>['candidate']> {
  const shown = await logseqEditor.currentPage?.();
  if (shown?.kind !== 'page') return null;

  const graph = await activeGraph();
  const [page] = await graph.byUuids([shown.uuid]);
  return projectCandidate(wholePages(graph), page);
}

/** Removes only lines that name the project and nothing under them, so no other note goes with it. */
async function remove({ uuid }: ProjectSummary): Promise<void> {
  const graph = await activeGraph();
  const project = (await listedProjects(wholePages(graph)))?.find(({ page }) => page.uuid === uuid);
  const lines = project?.lines ?? [];

  if (
    (
      await graph.childIds(
        lines.map(({ id }) => id),
        'blocks',
      )
    ).length > 0
  ) {
    throw new Error(PAGE_ERROR.hasMore);
  }

  for (const line of lines) if (line.uuid) await logseqWriteEditors.blockEditor.removeBlock(line.uuid);

  // Without a Bridge nothing is connected. One that is only stopped refuses the project once it isn't listed.
  await currentBridgeClient()
    ?.projects.changeApps(uuid, { action: 'remove' })
    .catch(() => undefined);
}

function requireBridge(): BridgeClient {
  const bridge = currentBridgeClient();
  if (!bridge) throw new Error(PROJECT_APPS_TEXT.noBridge);

  return bridge;
}

/** The "AI Projects" page of the open graph, for the + menu. The graph is written only when the user asks for it. */
export const logseqProjects: ProjectsPort = {
  // Every chat with a project asks when Logseq shows another page.
  list: sharedRead(async () => listProjects(wholePages(await activeGraph()))),
  openProject: logseqEditor.openBlock,
  apps: {
    state: async (uuid) => requireBridge().projects.apps(uuid),
    change: async (uuid, change) => requireBridge().projects.changeApps(uuid, change),
  },
  files: {
    importFile: async (uuid, file, apply) => requireBridge().projects.importFile(uuid, file, apply),
    markPrivate: async (uuid) => requireBridge().projects.markPrivate(uuid),
  },
  investigations: {
    list: async (project) => requireBridge().projects.investigations(project),
    estimate: async (project, request) => requireBridge().projects.estimateInvestigation(project, request),
    start: async (project, request) => requireBridge().projects.startInvestigation(project, request),
    stop: async (uuid) => requireBridge().projects.stopInvestigation(uuid),
    goOn: async (uuid, choice) => requireBridge().projects.continueInvestigation(uuid, choice),
  },
  edit: { create, candidate, adopt, remove },
};

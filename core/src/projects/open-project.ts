import { isProjectHeading, PROJECT_HEADING } from '../contracts/projects.ts';
import type { ToolContext, ToolDef, ToolOutput } from '../contracts/tool.ts';
import { truncate } from '../shared/text-format.ts';
import { blockName, NOTHING_HIDDEN, outlineText } from '../tools/block-text.ts';
import { quotedArgument, readRun, withheldFrom } from '../tools/graph-read-request.ts';
import type { ReadRequest } from '../tools/graph-read-request.ts';
import { GraphReadCollector, hiddenRefTargets, nodeIdTag, titleOf } from '../tools/graph-read-rendering.ts';
import { objectInput } from '../tools/input-schema.ts';
import { argString, ToolInputError } from '../tools/tool-contracts.ts';
import { FULL_BRIEF } from './project-brief.ts';
import { listedProjects, mayUse, ProjectError, projectIn, readFullSections, readProject } from './project-page.ts';
import type { ListedProject, ProjectDeps } from './project-page.ts';
import { historyOf, timelineText } from './project-timeline.ts';
import { nodesOf, today } from './project-entries.ts';
import { readDay } from './project-records.ts';
import type { Day } from './project-records.ts';
import type { ProjectSection } from './project-brief.ts';

export const OPEN_PROJECT_TOOL = 'open_project';
const MAX_NAME_CHARS = 300;

const NOT_FOUND = (name: string): string =>
  `There is no project "${truncate(name, MAX_NAME_CHARS)}" that you can open. Call ${OPEN_PROJECT_TOOL} without "project" for the list.`;
const NO_PROJECTS = 'There is no project that you can open. The user lists projects on the page "AI Projects".';

/** The projects this caller can open: all it may see, or only those inside its own project. */
async function openable({ dependencies, collector, toolContext }: ReadRequest): Promise<ListedProject[]> {
  const projects = (await listedProjects(dependencies.reader)) ?? [];
  const { project } = toolContext;
  const inside = project?.isLimit ? (await project.members()).sets.projectIds : null;
  return projects.filter((listed) => (inside?.has(listed.page.id) ?? true) && mayUse(listed, collector));
}

function nameMatch(projects: readonly ListedProject[], name: string): ListedProject | undefined {
  const wanted = name.trim().toLowerCase();
  return projects.find(({ page }) => page.uuid?.toLowerCase() === wanted || page.title.toLowerCase() === wanted);
}

function find(projects: readonly ListedProject[], name: string): ListedProject {
  const found = nameMatch(projects, name);
  if (!found) throw new ToolInputError(NOT_FOUND(name));

  return found;
}

/** The project that was named, else the one of the chat or connection. Null means: list them. */
function chosen(projects: readonly ListedProject[], { args, toolContext }: ReadRequest): ListedProject | null {
  const name = argString(args, 'project', { required: false, max: MAX_NAME_CHARS });
  if (name !== undefined) return find(projects, name);

  const { homeProject } = toolContext;
  return homeProject === undefined ? null : find(projects, homeProject);
}

async function listText(projects: readonly ListedProject[], request: ReadRequest): Promise<string> {
  if (projects.length === 0) return NO_PROJECTS;

  const pages = projects.map(({ page }) => page);
  const hidden = await hiddenRefTargets(request.dependencies, request.collector, pages);
  return ['Projects:', ...pages.map((page) => `- ${titleOf(page, hidden)}`)].join('\n');
}

async function sectionsOf(
  { dependencies, collector }: ReadRequest,
  { page }: ListedProject,
): Promise<ProjectSection[]> {
  const projects = (await listedProjects(dependencies.reader)) ?? [];
  return readFullSections(dependencies, { page, projects, collector });
}

function dayArgument(args: ReadRequest['args']): Day | null {
  const text = argString(args, 'as_of', { required: false, max: MAX_NAME_CHARS });
  if (text === undefined) return null;

  const day = readDay(text);
  if (day === null) throw new ToolInputError('"as_of" must be a day, such as 2026-04-01');

  return day;
}

/** Decisions and state on one day: what was known then, and what is known about it today. */
async function openDay(request: ReadRequest, project: ListedProject, day: Day): Promise<ToolOutput> {
  const { dependencies, collector } = request;
  const history = historyOf(await sectionsOf(request, project));
  const nodes = nodesOf([...history.decisions, ...history.states]);
  const hidden = await hiddenRefTargets(dependencies, collector, [project.page, ...nodes]);
  for (const node of nodes) collector.markSent(node);

  const name = titleOf(project.page, hidden);
  return collector.output(`# ${name}\n${timelineText(history, { day, today: today(), hidden })}`);
}

/** The page of a project by name or id, if this caller can open it. */
export async function findProject(
  dependencies: ProjectDeps,
  name: string,
  toolContext: ToolContext,
): Promise<string | null> {
  await dependencies.ensureGraph();
  const { project, locality } = toolContext;
  const limit = project?.isLimit ? await project.members() : undefined;
  const collector = new GraphReadCollector(dependencies.policy, locality, { limit });
  const projects = await openable({ dependencies, collector, args: {}, toolContext });
  return nameMatch(projects, name)?.page.uuid ?? null;
}

/** Everything under one heading, for when the short version left something out. */
async function openPart(request: ReadRequest, project: ListedProject, part: string): Promise<ToolOutput> {
  const { dependencies, collector } = request;
  const sections = await sectionsOf(request, project);
  const found = sections.filter(({ block }) => isProjectHeading(blockName(block, NOTHING_HIDDEN), part));

  if (found.length === 0) {
    const blocks = sections.map(({ block }) => block);
    const hiddenLinks = await hiddenRefTargets(dependencies, collector, blocks);
    const names = blocks.map((block) => blockName(block, hiddenLinks)).filter((name) => name !== '');
    throw new ToolInputError(`This project has no part "${part}". It has: ${names.join(', ') || 'nothing yet'}.`);
  }

  const items = found.flatMap((section) => [
    { node: section.block, depth: 0 },
    ...section.items.map(({ node, depth }) => ({ node, depth: depth + 1 })),
  ]);
  const hidden = await hiddenRefTargets(
    dependencies,
    collector,
    items.map(({ node }) => node),
  );
  const lines = items.map((item) => {
    collector.markSent(item.node);
    return `${outlineText(item, hidden)}${nodeIdTag(item.node)}`;
  });
  return collector.output(lines.join('\n'));
}

/** Instructions are followed only in the user's own project, never because another one was opened. */
function guideFor({ homeProject, client }: ToolContext, uuid: string, instructions: string): Pick<ToolOutput, 'guide'> {
  const isOwn = client !== undefined && homeProject?.toLowerCase() === uuid.toLowerCase();
  return isOwn && instructions !== '' ? { guide: instructions } : {};
}

async function openBrief(request: ReadRequest, { page }: ListedProject): Promise<ToolOutput> {
  const { dependencies, collector, toolContext } = request;
  const uuid = page.uuid as string;
  const project = await readProject(dependencies, {
    ...{ uuid, locality: collector.locality, plan: FULL_BRIEF },
    withheldPages: withheldFrom(toolContext, dependencies),
  });
  return {
    text: project.brief,
    sentUuids: project.sentUuids,
    hiddenCount: project.hiddenCount,
    ...guideFor(toolContext, uuid, project.instructions),
  };
}

async function openProject(request: ReadRequest): Promise<ToolOutput> {
  const projects = await openable(request);
  const project = chosen(projects, request);
  if (!project) return request.collector.output(await listText(projects, request));

  // Checked again by id, with the reason when it is hidden.
  projectIn(projects, project.page.uuid as string, request.collector);
  const day = dayArgument(request.args);
  if (day !== null) return openDay(request, project, day);

  const part = argString(request.args, 'part', { required: false, max: MAX_NAME_CHARS });
  return part === undefined ? openBrief(request, project) : openPart(request, project, part);
}

export function openProjectTool(dependencies: ProjectDeps): ToolDef {
  const run = readRun(dependencies, openProject);
  return {
    name: OPEN_PROJECT_TOOL,
    kind: 'read',
    description:
      "Read one of the user's projects: goals, current state, decisions, open questions and what else is on its page. " +
      'Without "project" it opens the project of this chat or connection, or lists the projects when there is none. ' +
      `"part" gives everything under one heading, such as "${PROJECT_HEADING.decisions}" or "${PROJECT_HEADING.meetings}". ` +
      '"as_of" (YYYY-MM-DD) gives the decisions and state of that day: what was known then, and what is known about it today. ' +
      "Use the search tools for the project's other notes.",
    inputSchema: objectInput({
      project: { type: 'string', description: 'Name of the project' },
      part: { type: 'string', description: 'A heading on its page' },
      as_of: { type: 'string', description: 'A day, YYYY-MM-DD' },
    }),
    label: ({ project }) => (project ? `opening project ${quotedArgument(project)}` : 'opening the project'),
    run: async (args, toolContext) => {
      try {
        return await run(args, toolContext);
      } catch (error) {
        throw error instanceof ProjectError ? new ToolInputError(error.forModel) : error;
      }
    },
  };
}

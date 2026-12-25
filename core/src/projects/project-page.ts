import { AI_PAGES } from '../contracts/chat-memory.ts';
import {
  isProjectHeading,
  MAX_PROJECT_INSTRUCTION_CHARACTERS,
  MAX_PROJECT_NAME_CHARACTERS,
  PROJECT_HEADING,
  PROJECTS_PAGE,
} from '../contracts/projects.ts';
import type { ProjectSummary } from '../contracts/projects.ts';
import { isPage } from '../graph/graph-entities.ts';
import type { GNode } from '../graph/graph-entities.ts';
import { findsNewProperty } from '../graph/new-properties.ts';
import type { PageReader } from '../graph/whole-pages.ts';
import { isUnlisted, visibleTo } from '../policy/privacy-policy.ts';
import type { Locality } from '../policy/privacy-policy.ts';
import { truncate } from '../shared/text-format.ts';
import { blockName, NOTHING_HIDDEN, outlineText } from '../tools/block-text.ts';
import type { HiddenReferences } from '../tools/block-text.ts';
import type { ReadToolDeps } from '../tools/graph-read-contracts.ts';
import { guardedRead } from '../tools/graph-read-guard.ts';
import {
  buildTree,
  GraphReadCollector,
  hiddenRefTargets,
  titleOf,
  visibleOutline,
} from '../tools/graph-read-rendering.ts';
import type { OutlineItem } from '../tools/graph-read-rendering.ts';
import { hasAgentInstruction, instructionTree, projectRuleText, showsAgentInstruction } from './agent-instruction.ts';
import { draftBrief, draftNodes, writeBrief } from './project-brief.ts';
import type { BriefPlan, ProjectSection } from './project-brief.ts';
import { taggedEntries } from './project-lines.ts';
import type { TaggedEntry } from './project-lines.ts';
import { PROJECT_ERROR, WHOLE_PROJECT } from './project-constants.ts';

/** A "[[link]]" in a block's text. A "#[[tag]]" says what a line is, not which project it is. */
const PAGE_LINK = /(?<!#)\[\[([^[\]]+)\]\]/gu;
/** A tag page can be a project. Properties and Logseq's own pages can't. */
const OWN_TAG_IDENT = /^(?:user|plugin)\.class/u;

/**
 * A project that can't be sent as it is. The message is for the user. A tool gives `forModel` instead, which names
 * nothing.
 */
export class ProjectError extends Error {
  readonly forModel: string;

  constructor(message: string, forModel = message) {
    super(message);
    this.forModel = forModel;
  }
}

export type ProjectRequest = {
  uuid: string;
  locality: Locality;
  plan: BriefPlan;
  /** Pages this reader never gets. Links to saved chats go with them. */
  withheldPages?: readonly string[];
};
export type ProjectText = {
  uuid: string;
  name: string;
  /** Both as one model may read them, not yet checked for banned words. */
  brief: string;
  instructions: string;
  sentUuids: string[];
  /** Blocks left out because this model may not see them. */
  hiddenCount: number;
};

/** A project's page, and the lines of "AI Projects" that name it. */
export type ListedProject = { page: GNode; lines: GNode[]; listPage: GNode };

/** The pages a line links to, in the order of its text. Logseq keeps a link as the page's id or its title. */
export function linkedPageIds({ title, refs }: GNode): number[] {
  return [...title.matchAll(PAGE_LINK)].flatMap(([, link = '']) => {
    const target = link.trim().toLowerCase();
    return refs.find((ref) => ref.uuid?.toLowerCase() === target || ref.title.toLowerCase() === target)?.id ?? [];
  });
}

/** Not a journal day, a page the AI's own features use, or one of Logseq's. */
export function canBeProject(node: GNode | undefined): node is GNode {
  if (!node?.uuid || node.name === null || !isPage(node) || node.journalDay !== null) return false;
  if (AI_PAGES.some((title) => title.toLowerCase() === node.title.toLowerCase())) return false;

  return node.ident === null || OWN_TAG_IDENT.test(node.ident);
}

/** Every top-level line of "AI Projects" names one project: the first page it links to that can be one. */
export async function listedProjects(reader: PageReader): Promise<ListedProject[] | null> {
  const listPage = await reader.pageByTitle(PROJECTS_PAGE);
  if (!listPage) return null;

  const topBlocks = buildTree(listPage, await reader.pageBlocks(listPage.id)).children.get(listPage.id) ?? [];
  const links = topBlocks.map((line) => ({ line, pageIds: linkedPageIds(line) }));
  const pages = await reader.byIds([...new Set(links.flatMap(({ pageIds }) => pageIds))]);
  const pagesById = new Map(pages.map((page) => [page.id, page]));
  const projects = new Map<number, ListedProject>();

  for (const { line, pageIds } of links) {
    const page = pageIds.map((id) => pagesById.get(id)).find(canBeProject);
    if (!page) continue;

    const project = projects.get(page.id) ?? { page, lines: [], listPage };
    project.lines.push(line);
    projects.set(page.id, project);
  }

  return [...projects.values()];
}

/** The user's own list, in page order. It is for the panel only: nothing here goes to a model. */
export async function listProjects(reader: PageReader): Promise<ProjectSummary[] | null> {
  const projects = await listedProjects(reader);
  if (!projects) return null;

  return projects.map(({ page }) => summaryOf(page));
}

function summaryOf(page: GNode): ProjectSummary {
  return { uuid: page.uuid as string, name: truncate(titleOf(page, NOTHING_HIDDEN), MAX_PROJECT_NAME_CHARACTERS) };
}

/** A page that isn't a project yet. The AI would follow the instructions that already stand on it. */
export type ProjectCandidate = ProjectSummary & { hasInstructions: boolean };

/** What the user would get by making this page a project; null when it can't be one or is one already. */
export async function projectCandidate(reader: PageReader, page: GNode | undefined): Promise<ProjectCandidate | null> {
  if (!canBeProject(page)) return null;

  const projects = (await listedProjects(reader)) ?? [];
  if (projects.some((project) => project.page.id === page.id)) return null;

  const fields = (await reader.pageBlocks(page.id)).filter(({ parentId }) => parentId === page.id);
  return {
    ...summaryOf(page),
    hasInstructions: [page, ...fields].some(hasAgentInstruction),
  };
}

/**
 * A mark on a line of "AI Projects" hides its project too. The text of that page never goes to a model,
 * so a Cloud list has to name only the project's own page.
 */
export function mayUse({ page, lines, listPage }: ListedProject, collector: GraphReadCollector): boolean {
  if (!collector.isVisible(page, [])) return false;

  return lines.every((line) => {
    const verdict = collector.policy.evaluate({ node: line, chain: [listPage] });
    return visibleTo(verdict.visibility, collector.locality) || isUnlisted(verdict);
  });
}

export function projectIn(
  projects: readonly ListedProject[],
  uuid: string,
  collector: GraphReadCollector,
): ListedProject {
  const project = projects.find(({ page }) => page.uuid?.toLowerCase() === uuid.toLowerCase());
  if (!project) throw new ProjectError(PROJECT_ERROR.missing, PROJECT_ERROR.unavailable);

  if (!mayUse(project, collector)) {
    const name = titleOf(project.page, NOTHING_HIDDEN);
    throw new ProjectError(PROJECT_ERROR.hidden(name, collector.locality), PROJECT_ERROR.unavailable);
  }

  return project;
}

export async function readSections(
  reader: PageReader,
  page: GNode,
  collector: GraphReadCollector,
): Promise<ProjectSection[]> {
  return (await readFields(reader, page, collector)).sections;
}

/** The top-level blocks of a project's page. `rules` has what the user wrote for the AI, about the page and each block. */
type ProjectFields = { sections: ProjectSection[]; rules: ProjectSection[]; blocks: readonly GNode[] };

async function readFields(reader: PageReader, page: GNode, collector: GraphReadCollector): Promise<ProjectFields> {
  const blocks = await reader.pageBlocks(page.id);
  const tree = buildTree(page, blocks);
  const root = { id: page.id, chain: [page], maxDepth: Number.POSITIVE_INFINITY };
  const sections: { block: GNode; items: OutlineItem[] }[] = [];

  for (const { node, depth } of visibleOutline(tree, root, collector)) {
    if (depth === 0) sections.push({ block: node, items: [] });
    else sections.at(-1)?.items.push({ node, depth: depth - 1 });
  }

  const rules = [page, ...sections.map(({ block }) => block)]
    .filter(hasAgentInstruction)
    .map((block) => ({
      block,
      items: visibleOutline(
        instructionTree(tree, block, blocks),
        { ...root, id: block.id, chain: block === page ? [page] : [block, page] },
        collector,
      ),
    }))
    .filter(({ items }) => items.some(({ node }) => node.title.trim() !== ''));
  return { sections, rules, blocks };
}

/** Puts lines from other pages under the heading they belong to, as if they stood there. */
export function withTagged(
  sections: readonly ProjectSection[],
  entries: readonly TaggedEntry[],
  page: GNode,
): ProjectSection[] {
  const merged = [...sections];

  for (const { heading, items } of entries) {
    const index = merged.findIndex(({ block }) => isProjectHeading(blockName(block, NOTHING_HIDDEN), heading));
    // Without that heading on the page, the lines get one that stands for no block.
    const section = merged[index] ?? { block: { ...page, uuid: null, title: heading, tags: [] }, items: [] };
    const filled = { ...section, items: [...section.items, ...items] };
    if (index === -1) merged.push(filled);
    else merged[index] = filled;
  }

  return merged;
}

type SectionsRequest = { page: GNode; projects: readonly ListedProject[]; collector: GraphReadCollector };

/** Every part of a project, with the decisions, questions and experiments noted on other pages. */
export async function readFullSections(dependencies: ProjectDeps, request: SectionsRequest): Promise<ProjectSection[]> {
  return (await readFullFields(dependencies, request)).sections;
}

async function readFullFields(
  dependencies: ProjectDeps,
  { page, projects, collector }: SectionsRequest,
): Promise<ProjectFields> {
  const projectIds = new Set(projects.map((project) => project.page.id));
  const [{ sections, ...own }, tagged] = await Promise.all([
    readFields(dependencies.pages ?? dependencies.reader, page, collector),
    taggedEntries(dependencies, { page, projectIds, collector }),
  ]);
  return { ...own, sections: withTagged(sections, tagged, page) };
}

function isChatList({ block }: ProjectSection): boolean {
  return isProjectHeading(blockName(block, NOTHING_HIDDEN), PROJECT_HEADING.conversations);
}

function ruleText({ block, items }: ProjectSection, hidden: HiddenReferences): string {
  if (isPage(block)) return `${WHOLE_PROJECT}\n${projectRuleText(items, hidden)}\n`;

  return `Field “${blockName(block, hidden)}”\n${items.map((item) => outlineText(item, hidden)).join('\n')}`;
}

function instructionsOf(rules: readonly ProjectSection[], hidden: HiddenReferences): string {
  const text = rules
    .filter(({ block }) => showsAgentInstruction(block, hidden))
    .map((rule) => ruleText(rule, hidden))
    .join('\n')
    .trim();

  if (text.length > MAX_PROJECT_INSTRUCTION_CHARACTERS) {
    throw new ProjectError(PROJECT_ERROR.longInstructions(text.length));
  }

  return text;
}

/** `pages` reads whole pages where the plain reader refuses long ones. */
export type ProjectDeps = ReadToolDeps & { pages?: PageReader };

/**
 * Reads a chat's project again, as one model may see it. A model follows the instructions in it, so this
 * takes the page's id only, and accepts only a page that the user's list names.
 */
export function readProject(dependencies: ProjectDeps, request: ProjectRequest): Promise<ProjectText> {
  return guardedRead(dependencies, async () => {
    const fields = await readRequested(dependencies, request);
    const isOld = await findsNewProperty(dependencies.reader, fields.blocks);
    return projectText(dependencies, request, isOld ? await readRequested(dependencies, request) : fields);
  });
}

type RequestedFields = ProjectFields & { page: GNode; collector: GraphReadCollector };

async function readRequested(
  dependencies: ProjectDeps,
  { uuid, locality, plan, withheldPages = [] }: ProjectRequest,
): Promise<RequestedFields> {
  const pages = dependencies.pages ?? dependencies.reader;
  const collector = new GraphReadCollector(dependencies.policy, locality, { withheldPages });
  const projects = (await listedProjects(pages)) ?? [];
  const { page } = projectIn(projects, uuid, collector);
  const fields = plan.isFull
    ? await readFullFields(dependencies, { page, projects, collector })
    : await readFields(pages, page, collector);
  return { ...fields, page, collector };
}

async function projectText(
  dependencies: ProjectDeps,
  { plan, withheldPages = [] }: ProjectRequest,
  { page, collector, rules, sections: read }: RequestedFields,
): Promise<ProjectText> {
  const sections = withheldPages.length > 0 ? read.filter((section) => !isChatList(section)) : read;
  const draft = draftBrief(page, sections, plan);
  const ruleNodes = rules.flatMap(({ block, items }) => [block, ...items.map(({ node }) => node)]);
  const hidden = await hiddenRefTargets(dependencies, collector, [...draftNodes(draft), ...ruleNodes]);
  const brief = writeBrief(draft, hidden);
  const shown = [...brief.nodes, ...ruleNodes].flatMap((node) => node.uuid ?? []);
  return {
    uuid: page.uuid as string,
    name: truncate(titleOf(page, hidden), MAX_PROJECT_NAME_CHARACTERS),
    brief: brief.text,
    instructions: instructionsOf(rules, hidden),
    sentUuids: [...new Set(shown)],
    hiddenCount: collector.hidden,
  };
}

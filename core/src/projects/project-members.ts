import type { GraphPort } from '../contracts/graph-port.ts';
import { isProjectHeading, PROJECT_HEADING } from '../contracts/projects.ts';
import { chainOf, isPage, pageParentsOf } from '../graph/graph-entities.ts';
import type { GNode, PropertyInfo } from '../graph/graph-entities.ts';
import type { PageReader } from '../graph/whole-pages.ts';
import { blockName, NOTHING_HIDDEN } from '../tools/block-text.ts';
import { GraphReadCollector } from '../tools/graph-read-rendering.ts';
import type { Locality } from '../policy/privacy-policy.ts';
import { isProjectLine } from './project-lines.ts';
import { canBeProject, linkedPageIds, listedProjects, mayUse, projectIn, readSections } from './project-page.ts';
import type { ListedProject, ProjectDeps } from './project-page.ts';
import type { ProjectSection } from './project-brief.ts';

/**
 * What belongs to a project, for every reader: its page and the pages inside it, the pages listed under "Pages",
 * single lines elsewhere that link to it (with what is under them), and the same for its sub-projects. Links,
 * dates and tags in the project's own text pull nothing in, or one dated decision would add that whole day.
 */

const MAX_SUBPROJECT_DEPTH = 3;
/** A wrong parent loop in the graph must end somewhere. */
const MAX_PAGE_DEPTH = 20;
/** A line that is nothing but one link. A meeting written on the page itself can name anything. */
const ONLY_A_LINK = /^\[\[[^[\]]+\]\]$/u;

export function isLinkLine({ title }: GNode): boolean {
  return ONLY_A_LINK.test(title.trim());
}

type ChildReader = Pick<GraphPort<GNode, PropertyInfo>, 'childIds' | 'byIds'>;
export type MemberSets = {
  /** The project's page and those of its sub-projects. */
  projectIds: ReadonlySet<number>;
  /** Pages that belong with everything on them. */
  pageIds: ReadonlySet<number>;
  /** Lines on other pages that belong with everything under them. */
  lineIds: ReadonlySet<number>;
};

/** What belongs to one project, as one model may see it. */
export class ProjectMembers {
  readonly sets: MemberSets;

  constructor(sets: MemberSets) {
    this.sets = sets;
  }

  has(node: GNode): boolean {
    const chain = chainOf(node);
    const page = isPage(node) ? node : chain.at(-1);
    return this.#hasPage(page, node.pageId) || [node, ...chain].some(({ id }) => this.sets.lineIds.has(id));
  }

  /** A page made inside the project's page a moment ago counts too. */
  #hasPage(page: GNode | undefined, pageId: number | null): boolean {
    if (this.sets.pageIds.has(page?.id ?? pageId ?? -1)) return true;

    return page !== undefined && pageParentsOf(page).some(({ id }) => this.sets.projectIds.has(id));
  }
}

function under(sections: readonly ProjectSection[], heading: string): GNode[] {
  return sections
    .filter(({ block }) => isProjectHeading(blockName(block, NOTHING_HIDDEN), heading))
    .flatMap(({ block, items }) => [block, ...items.map(({ node }) => node)]);
}

/** The pages that hold a project's meetings and documents: lines right under the heading that are only a link. */
export function recordPageIds(sections: readonly ProjectSection[]): number[] {
  return sections
    .filter(({ block }) => {
      const name = blockName(block, NOTHING_HIDDEN);
      return isProjectHeading(name, PROJECT_HEADING.meetings) || isProjectHeading(name, PROJECT_HEADING.documents);
    })
    .flatMap(({ items }) => items)
    .filter(({ node, depth }) => depth === 0 && isLinkLine(node))
    .flatMap(({ node }) => linkedPageIds(node));
}

type Listed = { project: ListedProject; pageIds: number[]; subprojectIds: number[] };

/** One read of the members of one project. */
class MemberSearch {
  readonly #dependencies: ProjectDeps;
  readonly #pages: PageReader;
  readonly #collector: GraphReadCollector;
  readonly #projects: readonly ListedProject[];

  constructor(dependencies: ProjectDeps, collector: GraphReadCollector, projects: readonly ListedProject[]) {
    this.#dependencies = dependencies;
    this.#pages = dependencies.pages ?? dependencies.reader;
    this.#collector = collector;
    this.#projects = projects;
  }

  async read(uuid: string): Promise<ProjectMembers> {
    const listed = await this.#withSubprojects(projectIn(this.#projects, uuid, this.#collector));
    const projectIds = listed.map(({ project }) => project.page.id);
    const [inner, lines, linked] = await Promise.all([
      pagesInside(this.#dependencies.reader, projectIds),
      Promise.all(projectIds.map((id) => this.#linesTo(id))),
      this.#pages.byIds([...new Set(listed.flatMap(({ pageIds }) => pageIds))]),
    ]);
    const pages = linked.filter((page) => canBeProject(page) && this.#collector.isVisible(page, []));
    return new ProjectMembers({
      projectIds: new Set(projectIds),
      pageIds: new Set([...projectIds, ...inner, ...pages.map(({ id }) => id)]),
      lineIds: new Set(lines.flat()),
    });
  }

  /** Each project once, so two that name each other end the search. A hidden one is left out. */
  async #withSubprojects(first: ListedProject): Promise<Listed[]> {
    const found = new Map<number, Listed>();
    let level = [first];

    for (let depth = 0; depth <= MAX_SUBPROJECT_DEPTH && level.length > 0; depth += 1) {
      const read = await Promise.all(level.map((project) => this.#listedOn(project)));
      for (const listed of read) found.set(listed.project.page.id, listed);

      const named = new Set(read.flatMap(({ subprojectIds }) => subprojectIds));
      level = this.#projects.filter(
        (project) => named.has(project.page.id) && !found.has(project.page.id) && mayUse(project, this.#collector),
      );
    }

    return [...found.values()];
  }

  async #listedOn(project: ListedProject): Promise<Listed> {
    const sections = await readSections(this.#pages, project.page, this.#collector);
    return {
      project,
      pageIds: [...under(sections, PROJECT_HEADING.pages).flatMap(linkedPageIds), ...recordPageIds(sections)],
      subprojectIds: under(sections, PROJECT_HEADING.subprojects).flatMap(linkedPageIds),
    };
  }

  async #linesTo(projectId: number): Promise<number[]> {
    const lines = await this.#dependencies.reader.backlinks(projectId, Number.MAX_SAFE_INTEGER);
    const projectIds = new Set(this.#projects.map(({ page }) => page.id));
    return lines.filter((line) => isProjectLine(line, { projectIds, collector: this.#collector })).map(({ id }) => id);
  }
}

async function pagesInside(reader: ChildReader, pageIds: readonly number[]): Promise<number[]> {
  const found = new Set<number>();
  let level = [...pageIds];

  for (let depth = 0; depth < MAX_PAGE_DEPTH && level.length > 0; depth += 1) {
    level = (await reader.childIds(level, 'pages')).filter((id) => !found.has(id) && !pageIds.includes(id));
    for (const id of level) found.add(id);
  }

  return [...found];
}

/** The ids of the lines on other pages and of every block under them, for an index that knows blocks by uuid. */
export function lineUuids(reader: ChildReader, { sets }: ProjectMembers): Promise<Set<string>> {
  return uuidsUnder(reader, sets.lineIds);
}

/** The ids of these blocks and of every block under them. */
export async function uuidsUnder(reader: ChildReader, ids: Iterable<number>): Promise<Set<string>> {
  const found = new Set(ids);
  let level = [...found];

  while (level.length > 0) {
    level = (await reader.childIds(level, 'blocks')).filter((id) => !found.has(id));
    for (const id of level) found.add(id);
  }

  const blocks = await reader.byIds([...found]);
  return new Set(blocks.flatMap(({ uuid }) => uuid?.toLowerCase() ?? []));
}

/** Throws `ProjectError` for a project that isn't listed or that this model may not see. */
export async function readMembers(
  dependencies: ProjectDeps,
  { uuid, locality }: { uuid: string; locality: Locality },
): Promise<ProjectMembers> {
  const collector = new GraphReadCollector(dependencies.policy, locality);
  const projects = (await listedProjects(dependencies.pages ?? dependencies.reader)) ?? [];
  return new MemberSearch(dependencies, collector, projects).read(uuid);
}

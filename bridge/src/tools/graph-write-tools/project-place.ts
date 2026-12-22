import type { PROJECT_HEADING } from '../../../../core/src/contracts/projects.ts';
import { isProjectHeading } from '../../../../core/src/contracts/projects.ts';
import type { GNode } from '../../graph/graph-entities/index.ts';
import { blockName, NOTHING_HIDDEN } from '../../../../core/src/tools/block-text.ts';
import { listedProjects, mayUse } from '../../../../core/src/projects/project-page.ts';
import { GraphReadCollector } from '../../../../core/src/tools/graph-read-rendering.ts';
import { ToolInputError } from '../tool-contracts/index.ts';
import type { ToolContext } from '../tool-contracts/index.ts';
import type { GraphWriter } from './graph-writer.ts';
import type { VisibleNotes } from './visible-notes.ts';

/** The CLI's target option. */
export type PlaceOptions = { 'target-page': string } | { 'target-uuid': string };
export type ProjectHeading = (typeof PROJECT_HEADING)[keyof typeof PROJECT_HEADING];

/** A place on a project's page, by the name of its heading. */
export class ProjectPlace {
  readonly page: GNode;
  readonly heading: ProjectHeading;
  readonly #notes: VisibleNotes;

  constructor(page: GNode, heading: ProjectHeading, notes: VisibleNotes) {
    this.page = page;
    this.heading = heading;
    this.#notes = notes;
  }

  get target(): string {
    return `under "${this.heading}" on page "${this.page.title}"`;
  }

  /** The heading's block, or null while the page has none that this caller may see. */
  async block(): Promise<GNode | null> {
    const blocks = await this.#notes.reader.pageBlocks(this.page.id);
    const found = blocks.find(
      (block) => block.parentId === this.page.id && isProjectHeading(blockName(block, NOTHING_HIDDEN), this.heading),
    );
    if (!found) return null;

    // A second heading beside a hidden one would tell nothing, but the text would land in the open.
    if (!this.#notes.canSee(found, [this.page])) {
      throw new ToolInputError(`"${this.heading}" of this project can't be changed by this AI.`);
    }

    return found;
  }

  /** Where a dry run can check the text, also while the heading is not there. */
  async previewOptions(): Promise<PlaceOptions> {
    const uuid = (await this.block())?.uuid;
    return uuid ? { 'target-uuid': uuid.toLowerCase() } : { 'target-page': this.page.title };
  }

  /** Where the CLI adds something under the heading. Makes the heading first when the page has none. */
  async options(writer: GraphWriter): Promise<{ 'target-uuid': string }> {
    const known = (await this.block())?.uuid;
    if (known) return { 'target-uuid': known.toLowerCase() };

    const made = await writer.apply(['upsert', 'block'], {
      'target-page': this.page.title,
      pos: 'last-child',
      content: this.heading,
    });
    const [uuid] = await writer.resultUuids(made);
    if (!uuid) throw new Error(`the heading "${this.heading}" could not be added`);

    return { 'target-uuid': uuid.toLowerCase() };
  }
}

/** The project of this chat or connection, if it has one that this caller can see. */
export async function homeProjectPlace(
  notes: VisibleNotes,
  { homeProject }: Pick<ToolContext, 'homeProject'>,
  heading: ProjectHeading,
): Promise<ProjectPlace | null> {
  if (homeProject === undefined) return null;

  const [page] = await notes.reader.byUuids([homeProject]);
  return page && notes.canSee(page) ? new ProjectPlace(page, heading, notes) : null;
}

/** A project that an app names. The page of an unlisted one is a page like any other, so it is refused. */
export async function namedProjectPlace(
  notes: VisibleNotes,
  { locality }: Pick<ToolContext, 'locality'>,
  { name, heading }: { name: string; heading: ProjectHeading },
): Promise<ProjectPlace> {
  const wanted = name.trim().toLowerCase();
  const projects = (await listedProjects(notes.reader)) ?? [];
  const collector = new GraphReadCollector(notes.policy, locality);
  const project = projects.find(
    ({ page }) => page.uuid?.toLowerCase() === wanted || page.title.toLowerCase() === wanted,
  );
  const page = project && mayUse(project, collector) ? await notes.findPage(project.page.title) : null;
  if (!page) throw new ToolInputError(`There is no project "${name}" that you can change. open_project lists them.`);

  return new ProjectPlace(page, heading, notes);
}

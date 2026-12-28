import { readWithNewProperties } from '../../../../core/src/graph/new-properties.ts';
import { pageByTitleOrDay } from '../../../../core/src/graph/page-lookup.ts';
import { chainOf, isPage } from '../../graph/graph-entities/index.ts';
import type { GNode } from '../../graph/graph-entities/index.ts';
import { isUuid } from '../../graph/graph-reader/index.ts';
import { isNoLessRestrictive, visibleTo } from '../../policy/privacy-policy/index.ts';
import { TOOL_ERROR } from '../../../../core/src/tools/tool-errors.ts';
import { ToolInputError } from '../tool-contracts/index.ts';
import type { ProjectMembers } from '../../../../core/src/projects/project-members.ts';
import type { ToolContext } from '../tool-contracts/index.ts';
import type { WriteToolDeps } from './types.ts';

/** A page or block with its ancestors, nearest first; the last one is the page. */
export type NoteEntry = { node: GNode; chain: GNode[] };

/** A tag/property can have a name too, but only a normal graph page is a valid page-write target. */
export function isRegularPage(node: GNode): boolean {
  return isPage(node) && node.name !== null && node.ident === null;
}

function linkedIds(node: GNode): number[] {
  return node.refs.map((reference) => reference.id);
}

/** The notes one caller may see. Hidden and missing read the same, so a refusal says nothing about what's there. */
export class VisibleNotes {
  readonly #dependencies: Pick<WriteToolDeps, 'reader' | 'policy'>;
  readonly #locality: ToolContext['locality'];
  readonly #limit: ProjectMembers | undefined;
  readonly #pageTitles = new Set<string>();
  readonly #namedNotes = new Map<number, GNode>();

  /** `limit`: the project that this caller may not leave. */
  constructor(
    dependencies: Pick<WriteToolDeps, 'reader' | 'policy'>,
    locality: ToolContext['locality'],
    limit?: ProjectMembers,
  ) {
    this.#limit = limit;
    this.#dependencies = dependencies;
    this.#locality = locality;
  }

  /** Titles of the pages this call named or will make, or that hold a block it named. */
  get pageTitles(): readonly string[] {
    return [...this.#pageTitles];
  }

  /** The pages and blocks this call named, with the ones above them. */
  get namedNotes(): readonly GNode[] {
    return [...this.#namedNotes.values()];
  }

  get namedBlocks(): readonly GNode[] {
    return this.namedNotes.filter((note) => !isPage(note));
  }

  /** For a title that no page has yet: a new page, or a new name for one. */
  addNewTitle(title: string): void {
    this.#pageTitles.add(title);
  }

  get reader(): WriteToolDeps['reader'] {
    return this.#dependencies.reader;
  }

  /** Read each time: the rules can change while a card waits. */
  get policy(): WriteToolDeps['policy'] {
    return this.#dependencies.policy;
  }

  canSee(node: GNode, chain: GNode[] = []): boolean {
    return visibleTo(this.policy.evaluate({ node, chain }).visibility, this.#locality);
  }

  /** Visible, and inside the project this caller is limited to. A link may name a page that it can't change. */
  #canChange(node: GNode, chain: GNode[] = []): boolean {
    return (this.#limit?.has(node) ?? true) && this.canSee(node, chain);
  }

  /** Whether a cloud model could see it, whoever is asking now. */
  canCloudSee(node: GNode, chain: GNode[]): boolean {
    return visibleTo(this.policy.evaluate({ node, chain }).visibility, 'cloud');
  }

  /** True if the changed entry is at least as private as the current one. */
  keepsPrivacy(current: NoteEntry, changed: NoteEntry): boolean {
    return isNoLessRestrictive(this.policy.evaluate(changed).visibility, this.policy.evaluate(current).visibility);
  }

  /** One query for all of them. */
  async blocks(uuids: readonly string[]): Promise<NoteEntry[]> {
    for (const uuid of uuids) if (!isUuid(uuid)) throw new ToolInputError(TOOL_ERROR.blockUuid);
    const nodes = await readWithNewProperties(this.reader, () => this.reader.byUuids([...uuids]));

    return uuids.map((uuid) => {
      const node = nodes.find((candidateNode) => candidateNode.uuid?.toLowerCase() === uuid.toLowerCase());
      const missing = new ToolInputError(`No block with id ${uuid}.`);
      if (!node || node.createdFromProperty !== null || isPage(node)) throw missing;

      const chain = chainOf(node);
      if (!this.#canChange(node, chain)) throw missing;

      [node, ...chain].forEach((note) => this.#remember(note));
      return { node, chain };
    });
  }

  async block(uuid: string): Promise<NoteEntry> {
    return (await this.blocks([uuid]))[0] as NoteEntry;
  }

  async findPage(title: string): Promise<GNode | null> {
    const page = await pageByTitleOrDay(this.reader, title, (found) => isRegularPage(found) && this.#canChange(found));
    if (page) this.#remember(page);

    return page;
  }

  #remember(note: GNode): void {
    this.#namedNotes.set(note.id, note);
    if (isPage(note)) this.#pageTitles.add(note.title);
  }

  async page(title: string): Promise<GNode> {
    const page = await this.findPage(title);
    if (!page) throw new ToolInputError(`No page named "${title}". (Use create_page first if it should be new.)`);

    return page;
  }

  /**
   * The nodes whose text can go to this caller as it is stored. A link shows the title of what it points
   * at, so text that links to something hidden is left out.
   */
  async readable(nodes: readonly GNode[]): Promise<GNode[]> {
    const hiddenIds = await this.hiddenNodeIds([...new Set(nodes.flatMap(linkedIds))]);
    return hiddenIds.size === 0 ? [...nodes] : nodes.filter((node) => !linkedIds(node).some((id) => hiddenIds.has(id)));
  }

  /** The ids that are missing or can't be seen. */
  async hiddenNodeIds(ids: readonly number[]): Promise<Set<number>> {
    if (ids.length === 0) return new Set();

    const nodesById = new Map((await this.reader.byIds([...ids])).map((node) => [node.id, node]));

    return new Set(
      ids.filter((id) => {
        const node = nodesById.get(id);
        return !node || !this.canSee(node, chainOf(node));
      }),
    );
  }
}

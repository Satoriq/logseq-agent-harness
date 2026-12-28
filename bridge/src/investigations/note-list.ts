import { AI_PAGES } from '../../../core/src/contracts/chat-memory.ts';
import type { PageBatchPort } from '../../../core/src/contracts/graph-port.ts';
import type { InvestigationScope } from '../../../core/src/contracts/investigations.ts';
import { isProjectHeading, PROJECT_HEADING } from '../../../core/src/contracts/projects.ts';
import { chainOf, isPage } from '../../../core/src/graph/graph-entities.ts';
import type { GNode } from '../../../core/src/graph/graph-entities.ts';
import { readMembers } from '../../../core/src/projects/project-members.ts';
import { listedProjects } from '../../../core/src/projects/project-page.ts';
import { showsWord } from '../../../core/src/policy/privacy-redaction.ts';
import { blockName, NOTHING_HIDDEN } from '../../../core/src/tools/block-text.ts';
import type { HiddenReferences } from '../../../core/src/tools/block-text.ts';
import type { GraphBlockTree } from '../../../core/src/tools/graph-read-contracts.ts';
import {
  buildTree,
  GraphReadCollector,
  hiddenRefTargets,
  titleOf,
  visibleOutline,
} from '../../../core/src/tools/graph-read-rendering.ts';
import type { OutlineItem } from '../../../core/src/tools/graph-read-rendering.ts';
import { fingerprint } from '../tools/graph-write-tools/import-ledger.ts';
import type { WriteToolDeps } from '../tools/graph-write-tools/index.ts';
import type { NoteReader } from './investigation-types.ts';

/** One note to read: a block on a page with everything under it, or a part of a long one. */
export type Note = { key: string; uuids: string[]; words: string; length: number };
export type NoteSelection = { project: string; scope: InvestigationScope; words: readonly string[] };
export type NoteDeps = Pick<WriteToolDeps, 'policy' | 'ensureGraph'> & {
  reader: WriteToolDeps['reader'] & Partial<Pick<PageBatchPort<GNode>, 'blocksOnPages'>>;
};

/** Small enough that a model doesn't lose the middle of it. */
const MAX_NOTE_CHARACTERS = 6_000;
const PAGES_AT_ONCE = 8;
const GRAPH_PAGE_BATCH = 32;
/** What the AI wrote or follows is not evidence. A chat can be opened from its own page. */
const LEFT_OUT: readonly string[] = [
  PROJECT_HEADING.investigations,
  PROJECT_HEADING.conversations,
  PROJECT_HEADING.subprojects,
  PROJECT_HEADING.pages,
];
const ALL_HEADINGS: readonly string[] = Object.values(PROJECT_HEADING);

type Root = { tree: GraphBlockTree; top: GNode; chain: GNode[] };

function hasHeading(block: GNode, headings: readonly string[]): boolean {
  const name = blockName(block, NOTHING_HIDDEN);
  return headings.some((heading) => isProjectHeading(name, heading));
}

function noteOf(items: readonly OutlineItem[]): Note {
  const titles = items.map(({ node }) => node.title);
  const uuids = items.map(({ node }) => (node.uuid as string).toLowerCase());
  const words = titles.join('\n');
  return { key: fingerprint(JSON.stringify([uuids, titles])), uuids, words: words.toLowerCase(), length: words.length };
}

/** Whole blocks, in order. One that is too long by itself is a part of its own. */
function inParts(items: readonly OutlineItem[]): Note[] {
  const parts: OutlineItem[][] = [];
  let characters = 0;

  for (const item of items) {
    const { length } = item.node.title;
    const isFull = parts.length === 0 || characters + length > MAX_NOTE_CHARACTERS;
    if (isFull) parts.push([]);

    characters = isFull ? length : characters + length;
    parts.at(-1)?.push(item);
  }

  return parts.map(noteOf);
}

/** Finds the notes for one investigation, as one model may see them. */
export class NoteList {
  readonly #dependencies: NoteDeps;
  readonly #collector: GraphReadCollector;
  readonly #locality: NoteReader['locality'];

  constructor(dependencies: NoteDeps, { locality, limit }: Pick<NoteReader, 'locality' | 'limit'>) {
    this.#dependencies = dependencies;
    this.#locality = locality;
    this.#collector = new GraphReadCollector(dependencies.policy, locality, { limit, withheldPages: AI_PAGES });
  }

  async read({ project, scope, words }: NoteSelection): Promise<Note[]> {
    const notes =
      scope === 'project'
        ? await this.#notesOf(await this.#projectRoots(project), words)
        : await this.#graphNotes(words);
    // Two lines can stand under each other and both link to the project.
    return [...new Map(notes.map((note) => [note.key, note])).values()];
  }

  async #notesOf(roots: readonly Root[], words: readonly string[]): Promise<Note[]> {
    const matching = await this.#withWords(roots, words);
    return matching.flatMap((root) => inParts(this.#itemsOf(root)));
  }

  /**
   * The words can stand anywhere in the note, or in the title of its page. The name of a hidden page in a link
   * doesn't count: finding the note by it would tell this model what the link hides.
   */
  async #withWords(roots: readonly Root[], words: readonly string[]): Promise<readonly Root[]> {
    if (words.length === 0) return roots;

    const nodesOf = (root: Root): GNode[] => [root.tree.page, ...this.#itemsOf(root).map(({ node }) => node)];

    const withWords = (some: readonly Root[], hidden: HiddenReferences): Root[] =>
      some.filter((root) => nodesOf(root).some((node) => words.some((word) => showsWord(titleOf(node, hidden), word))));

    // Most notes don't have the words at all, so only the links of the others are looked up.
    const found = withWords(roots, NOTHING_HIDDEN);
    const hidden = await hiddenRefTargets(this.#dependencies, this.#collector, found.flatMap(nodesOf));
    return withWords(found, hidden);
  }

  #itemsOf({ tree, top, chain }: Root): OutlineItem[] {
    if (!this.#collector.canOpen(top, chain)) return [];

    const under = visibleOutline(tree, { id: top.id, chain: [top, ...chain], maxDepth: Infinity }, this.#collector);
    const items = [{ node: top, depth: 0 }, ...under.map(({ node, depth }) => ({ node, depth: depth + 1 }))];
    return items.filter(({ node }) => node.uuid !== null && node.title.trim() !== '');
  }

  async #projectRoots(project: string): Promise<Root[]> {
    const { reader } = this.#dependencies;
    const { sets } = await readMembers(this.#dependencies, { uuid: project, locality: this.#locality });
    const lines = (await reader.byIds([...sets.lineIds])).filter(({ pageId }) => !sets.pageIds.has(pageId ?? -1));
    const [whole, others] = await Promise.all([
      this.#trees([...sets.pageIds]),
      this.#trees([...new Set(lines.flatMap(({ pageId }) => pageId ?? []))]),
    ]);
    return [
      ...whole.flatMap((tree) => topRoots(tree, sets.projectIds)),
      ...lines.flatMap((top) => {
        const tree = others.find(({ page }) => page.id === top.pageId);
        return tree ? [{ tree, top, chain: chainOf(top) }] : [];
      }),
    ];
  }

  async #graphPageIds(words: readonly string[]): Promise<number[]> {
    const { reader } = this.#dependencies;
    if (words.length === 0) return reader.indexPageIds();

    const found = await Promise.all(
      words.map(async (word) => ({ blocks: await reader.searchBlocks(word), pages: await reader.searchPages(word) })),
    );
    const blocks = await reader.byIds([...new Set(found.flatMap((hits) => hits.blocks))]);
    return [...new Set([...found.flatMap((hits) => hits.pages), ...blocks.flatMap(({ pageId }) => pageId ?? [])])];
  }

  /** Keep only one batch of page trees in memory, even when every journal and page is in scope. */
  async #graphNotes(words: readonly string[]): Promise<Note[]> {
    const pageIds = await this.#graphPageIds(words);
    const projects = (await listedProjects(this.#dependencies.reader)) ?? [];
    const projectIds = new Set(projects.map(({ page }) => page.id));
    const notes: Note[] = [];

    for (let start = 0; start < pageIds.length; start += GRAPH_PAGE_BATCH) {
      const trees = await this.#trees(pageIds.slice(start, start + GRAPH_PAGE_BATCH));
      const roots = trees.flatMap((tree) => topRoots(tree, projectIds));
      for (const note of await this.#notesOf(roots, words)) notes.push(note);
    }

    return notes;
  }

  /** Use one Logseq query for a batch when available. Limit concurrency for individual reads. */
  async #trees(pageIds: readonly number[]): Promise<GraphBlockTree[]> {
    const { reader } = this.#dependencies;
    const pages = (await reader.byIds([...pageIds])).filter(
      (page) => isPage(page) && this.#collector.isVisible(page, chainOf(page)),
    );

    if (reader.blocksOnPages && pages.length > 0 && pages.length <= GRAPH_PAGE_BATCH) {
      const blocks = await reader.blocksOnPages(pages.map(({ id }) => id));
      return pages.map((page) =>
        buildTree(
          page,
          blocks.filter(({ pageId }) => pageId === page.id),
        ),
      );
    }

    const trees: GraphBlockTree[] = [];

    for (let start = 0; start < pages.length; start += PAGES_AT_ONCE) {
      const group = pages.slice(start, start + PAGES_AT_ONCE);
      trees.push(...(await Promise.all(group.map(async (page) => buildTree(page, await reader.pageBlocks(page.id))))));
    }

    return trees;
  }
}

/** The blocks right on a page. On a project's page, without its empty headings and what is no evidence. */
function topRoots(tree: GraphBlockTree, projectIds: ReadonlySet<number>): Root[] {
  const { page, children } = tree;
  const roots = (children.get(page.id) ?? []).map((top) => ({ tree, top, chain: [page] }));
  if (!projectIds.has(page.id)) return roots;

  return roots.filter(({ top }) => {
    const isEmpty = !children.has(top.id);
    return !hasHeading(top, LEFT_OUT) && !(isEmpty && hasHeading(top, ALL_HEADINGS));
  });
}

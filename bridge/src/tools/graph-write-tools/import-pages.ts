import { PROJECT_HEADING } from '../../../../core/src/contracts/projects.ts';
import { compareByOrder } from '../../../../core/src/graph/block-order.ts';
import type { GNode } from '../../../../core/src/graph/graph-entities.ts';
import type { ImportKind } from '../../../../core/src/import/import-types.ts';
import { isKeptFromCloud } from '../../../../core/src/projects/private-pages.ts';
import { linkedPageIds } from '../../../../core/src/projects/project-page.ts';
import { isLinkLine } from '../../../../core/src/projects/project-members.ts';
import { PRIVATE_TAG } from '../../policy/privacy-policy/index.ts';
import { tagsEdn } from '../graph-write-text.ts';
import { ToolInputError } from '../tool-contracts/index.ts';
import type { WriteCall } from './approval-flow.ts';
import { createMissingTag, localOnlyOptions } from './graph-tags.ts';
import { MAX_TITLE_SUFFIX } from './graph-write-tools-constants.ts';
import { projectHeading } from './insert-place.ts';
import type { ProjectPlace } from './project-place.ts';
import { isRegularPage } from './visible-notes.ts';

const KIND_PLACE = {
  meeting: { heading: PROJECT_HEADING.meetings, suffix: 'meetings' },
  document: { heading: PROJECT_HEADING.documents, suffix: 'documents' },
} as const;
/** Characters that a page link or the CLI can't have in a title. */
const LINK_BREAKING_CHARACTERS = /[[\]#/\\]+/gu;
const HIDDEN_PAGE = (heading: string): string =>
  `The page for "${heading}" of this project is hidden from this AI, so nothing was imported.`;
/** Each edit makes note search read the whole page again, so a fuller one gets a second page beside it. */
const MAX_PAGE_BLOCKS = 3_000;

/** The pages that hold a project's meetings or documents. They are linked right under the heading. */
export type ImportPages = {
  place: ProjectPlace;
  suffix: string;
  pages: GNode[];
  /** The user keeps this part from cloud models. The mark on the heading doesn't reach a page of its own. */
  isPrivate: boolean;
  /** This caller may not see the page that the next item would go on. */
  isLastHidden: boolean;
};

export async function readImportPages(call: WriteCall, kind: ImportKind): Promise<ImportPages> {
  const { notes } = call;
  const { heading, suffix } = KIND_PLACE[kind];
  const place = await projectHeading(call, heading);
  const block = await place.block();
  const lines = block ? await notes.reader.childBlocks([block.id]) : [];
  const ids = lines.toSorted(compareByOrder).filter(isLinkLine).flatMap(linkedPageIds);
  const found = new Map((await notes.reader.byIds(ids)).map((page) => [page.id, page]));
  const linked = [...new Set(ids)].flatMap((id) => found.get(id) ?? []).filter(isRegularPage);
  const pages = linked.filter((page) => notes.canSee(page));
  return {
    place,
    suffix,
    pages,
    isLastHidden: pages.at(-1) !== linked.at(-1),
    isPrivate: isKeptFromCloud(notes.policy, block ?? place.page, block ? [place.page] : []),
  };
}

async function freeTitle({ notes }: WriteCall, { place, suffix }: ImportPages): Promise<string> {
  const name = place.page.title.replace(LINK_BREAKING_CHARACTERS, ' ').trim();

  for (let number = 1; number <= MAX_TITLE_SUFFIX; number += 1) {
    const title = number === 1 ? `${name} ${suffix}` : `${name} ${suffix} ${number}`;
    if (!(await notes.reader.pageByTitle(title))) return title;
  }

  throw new ToolInputError(`There are too many pages named "${name} ${suffix}".`);
}

/** The last page while it has room, else the title of a new one. Beside a hidden page that would be in the open. */
export async function pageForNewItem(call: WriteCall, importPages: ImportPages, blocks: number): Promise<string> {
  if (importPages.isLastHidden) throw new ToolInputError(HIDDEN_PAGE(importPages.place.heading));

  const last = importPages.pages.at(-1);

  if (last) {
    const count = (await call.notes.reader.pageBlocks(last.id)).length;
    if (count === 0 || count + blocks <= MAX_PAGE_BLOCKS) return last.title;
  }

  return freeTitle(call, importPages);
}

/** For pages that were made before the user marked their part. */
export async function markPrivatePages(call: WriteCall, kind: ImportKind): Promise<void> {
  const importPages = await readImportPages(call, kind);
  if (!importPages.isPrivate) return;

  for (const { title } of importPages.pages) await ensureImportPage(call, importPages, title);
}

/** What keeps a page from cloud models. Without a rule for the tag only the property does. */
async function privateMark({ writer, notes }: WriteCall): Promise<Record<string, string>> {
  if (notes.policy.tagLevel(PRIVATE_TAG) === null) return localOnlyOptions(writer);

  await createMissingTag(writer, PRIVATE_TAG);
  return { 'update-tags': tagsEdn([PRIVATE_TAG]) };
}

/** A page that goes on where a private one is full is private too. */
function needsMark({ notes: { policy } }: WriteCall, { pages, isPrivate }: ImportPages, page?: GNode): boolean {
  if (page) return isPrivate && !isKeptFromCloud(policy, page, []);

  const last = pages.at(-1);
  return isPrivate || (last !== undefined && isKeptFromCloud(policy, last, []));
}

/** Makes the page and links it where the project finds it. A page of a private part gets the mark too. */
export async function ensureImportPage(call: WriteCall, importPages: ImportPages, title: string): Promise<void> {
  const { writer } = call;
  const { place, pages } = importPages;
  const page = pages.find((candidate) => candidate.title === title);
  const isUnmarked = needsMark(call, importPages, page);

  if (!page || isUnmarked) {
    const mark = isUnmarked ? await privateMark(call) : {};
    await writer.apply(['upsert', 'page'], { page: title, ...mark });
  }

  if (page) return;

  const target = await place.options(writer);
  await writer.apply(['upsert', 'block'], { ...target, pos: 'last-child', content: `[[${title}]]` });
}

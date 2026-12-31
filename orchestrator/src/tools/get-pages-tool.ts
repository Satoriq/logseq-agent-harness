import type { GraphPort, PageBatchPort } from '../../../core/src/contracts/graph-port.ts';
import type { ToolDef, ToolOutput } from '../../../core/src/contracts/tool.ts';
import type { GNode, PropertyInfo, Ref } from '../../../core/src/graph/graph-entities.ts';
import { pagesByTitlesOrDays } from '../../../core/src/graph/page-lookup.ts';
import { renderGraphHitLines, visibleGraphItems } from '../../../core/src/tools/graph-hit-rendering.ts';
import type { GraphHit } from '../../../core/src/tools/graph-hit-rendering.ts';
import { pageLines, visiblePage } from '../../../core/src/tools/graph-outline-tools.ts';
import type { PageOutline } from '../../../core/src/tools/graph-outline-tools.ts';
import type { ReadToolDeps } from '../../../core/src/tools/graph-read-contracts.ts';
import { hiddenRefTargets, notFoundPage } from '../../../core/src/tools/graph-read-rendering.ts';
import {
  IDS_ARG,
  PAGE_NAME,
  PROPERTIES_ARG,
  propertyView,
  quotedArgument,
  readRun,
  wantsIds,
} from '../../../core/src/tools/graph-read-request.ts';
import type { ReadRequest } from '../../../core/src/tools/graph-read-request.ts';
import { objectInput } from '../../../core/src/tools/input-schema.ts';
import { newestFirst } from '../../../core/src/tools/note-order.ts';
import { searchPage } from '../../../core/src/tools/search-results.ts';
import { ToolInputError, argBool } from '../../../core/src/tools/tool-contracts.ts';

const MAX_PAGES = 10;
const MAX_TITLE_CHARS = 300;
const MAX_LINKS_PER_PAGE = 20;
/** As in `get_page` when no depth is asked for. */
const OUTLINE_DEPTH = 10;
const PAGE_SEPARATOR = '\n\n';

const TEXT = {
  linkedFrom: 'Linked from:',
  noLinks: 'Linked from: (no blocks)',
  moreLinks: (title: string) =>
    `(more blocks link here: get_backlinks for ${quotedArgument(title)} with offset ${MAX_LINKS_PER_PAGE})`,
  leftOut: (titles: readonly string[]) =>
    `Not read, because this result is full: ${titles.map((title) => quotedArgument(title, MAX_TITLE_CHARS)).join(', ')}. Ask for them in another call.`,
  titles: `"titles" must be a list of 1 to ${MAX_PAGES} page titles`,
} as const;

export type PageBatchDeps = ReadToolDeps & { reader: GraphPort<GNode, PropertyInfo> & PageBatchPort<GNode> };
type PageLinks = { hits: GraphHit[]; hasMore: boolean };
/** One page as the requester may see it. It counts as sent only once its text is in the result. */
type PageDraft = { request: ReadRequest; outline: PageOutline; links: PageLinks | undefined };

/**
 * Several pages, and what links to each, in one read. The Orchestrator starts a process for every query, so ten pages
 * here take as long as one page with `get_page`.
 */
export function getPagesTool(dependencies: PageBatchDeps): ToolDef {
  return {
    name: 'get_pages',
    kind: 'read',
    description:
      `Read up to ${MAX_PAGES} pages at once, each as in get_page but without images. It takes as long as one page, so ` +
      'use it for several people, projects or journal days.',
    inputSchema: objectInput(
      {
        titles: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          maxItems: MAX_PAGES,
          description: PAGE_NAME.many,
        },
        backlinks: {
          type: 'boolean',
          description: `Also list the newest ${MAX_LINKS_PER_PAGE} blocks that link to each page`,
        },
        properties: PROPERTIES_ARG,
        include_ids: IDS_ARG,
      },
      ['titles'],
    ),
    label: ({ titles }) => activityLabel(Array.isArray(titles) ? titles : []),
    run: readRun(dependencies, (request) => getPages(dependencies.reader, request)),
  };
}

function activityLabel(titles: readonly unknown[]): string {
  const named = titles.slice(0, MAX_PAGES).map((title) => quotedArgument(title, MAX_TITLE_CHARS));
  return `reading pages ${named.join(', ')}`;
}

/** Each title once, in the order asked for. */
function wantedTitles({ titles }: Record<string, unknown>): string[] {
  const isTitle = (title: unknown): title is string =>
    typeof title === 'string' && title.trim() !== '' && title.length <= MAX_TITLE_CHARS && !title.includes('\0');

  if (!Array.isArray(titles) || titles.length === 0 || titles.length > MAX_PAGES || !titles.every(isTitle)) {
    throw new ToolInputError(TEXT.titles);
  }

  return [...new Map(titles.map((title) => [title.toLowerCase(), title])).values()];
}

async function getPages(reader: PageBatchDeps['reader'], request: ReadRequest): Promise<ToolOutput> {
  const { args, collector, dependencies } = request;
  const titles = wantedTitles(args);
  const found = await pagesByTitlesOrDays(reader, titles, (page) => collector.canOpen(page, []));
  const pagesById = new Map([...found.values()].map((page) => [page.id, page]));
  const drafts = await draftsOf(reader, request, [...pagesById.values()]);
  const hiddenRefs = await hiddenRefTargets(dependencies, collector, drafts.flatMap(nodesOf));
  const textById = new Map(
    drafts.map((draft) => [draft.outline.page.id, { draft, text: draftText(draft, hiddenRefs) }]),
  );

  return fitted(
    request,
    titles.map((title) => {
      const page = found.get(title);
      return { title, ...((page && textById.get(page.id)) ?? { text: notFoundPage(title).text }) };
    }),
  );
}

async function draftsOf(
  reader: PageBatchPort<GNode>,
  request: ReadRequest,
  pages: readonly GNode[],
): Promise<PageDraft[]> {
  const ids = pages.map((page) => page.id);
  const [blocks, links] = await Promise.all([
    reader.blocksOnPages(ids),
    argBool(request.args, 'backlinks', false) ? reader.linksToPages(ids) : undefined,
  ]);
  return Promise.all(
    pages.map(async (page) => {
      const part = { ...request, collector: request.collector.part() };
      const outline = visiblePage(
        part,
        { page, blocks: blocks.filter(({ pageId }) => pageId === page.id) },
        OUTLINE_DEPTH,
      );
      const linking = links?.filter(({ refs }) => refs.some(({ id }) => id === page.id));
      return { request: part, outline, links: linking && (await visibleLinks(part, linking)) };
    }),
  );
}

/** The same choice and order as in `get_backlinks`: visible, inside the chat's project and its note search. */
async function visibleLinks(request: ReadRequest, linking: readonly GNode[]): Promise<PageLinks> {
  const ordered = newestFirst(linking, (page) => request.collector.isVisible(page, []));
  const { nodes, continuation } = await searchPage(
    request,
    ordered.map(({ id }) => id),
    { limit: MAX_LINKS_PER_PAGE, loaded: ordered },
  );
  const hits = visibleGraphItems(request.collector, nodes, { limit: MAX_LINKS_PER_PAGE });
  return { hits, hasMore: continuation.length > 0 };
}

function nodesOf({ outline, links }: PageDraft): GNode[] {
  return [outline.page, ...outline.items.map(({ node }) => node), ...(links?.hits.map(({ node }) => node) ?? [])];
}

function draftText({ request, outline, links }: PageDraft, hiddenRefs: Map<number, Ref>): string {
  const lines = pageLines(request, outline, hiddenRefs);
  if (!links) return lines.join('\n');
  if (links.hits.length === 0) return [...lines, TEXT.noLinks].join('\n');

  const options = { view: propertyView(request), includeIds: wantsIds(request, true), withPath: true };
  const more = links.hasMore ? [TEXT.moreLinks(outline.page.title)] : [];
  return [...lines, TEXT.linkedFrom, ...renderGraphHitLines(links.hits, hiddenRefs, options), ...more].join('\n');
}

type PageText = { title: string; text: string; draft?: PageDraft };

/** Whole pages until the result is full. The titles of the others are named, so that none is missed. */
function fitted({ collector }: ReadRequest, pages: readonly PageText[]): ToolOutput {
  const shown: string[] = [];
  const leftOut: string[] = [];
  let used = 0;

  for (const { title, text, draft } of pages) {
    if (shown.length > 0 && used + text.length > collector.maxCharacters) {
      leftOut.push(title);
      continue;
    }

    if (draft) collector.include(draft.request.collector);

    shown.push(text);
    used += text.length + PAGE_SEPARATOR.length;
  }

  const output = collector.output(shown.join(PAGE_SEPARATOR));
  return leftOut.length > 0 ? { ...output, text: `${TEXT.leftOut(leftOut)}${PAGE_SEPARATOR}${output.text}` } : output;
}

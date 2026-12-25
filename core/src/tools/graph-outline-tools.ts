import { EXCLUDED_NOTE_PAGES, PANEL_ONLY_PAGES } from '../contracts/chat-memory.ts';
import { HIDDEN_MARK, showsWord } from '../policy/privacy-redaction.ts';
import { PERIOD_ARGS, searchPeriod } from './search-period.ts';
import { inSearchScope, scopedQuestion } from './search-scope.ts';
import { newestFirst } from './note-order.ts';
import { OFFSET_ARG, pageOutput, searchPage, type SearchPage } from './search-results.ts';
import { plainOutput } from './plain-output.ts';
import { chainOf, isPage } from '../graph/graph-entities.ts';
import { pageByTitleOrDay } from '../graph/page-lookup.ts';
import type { GNode, Ref } from '../graph/graph-entities.ts';
import { compareByOrder } from '../graph/block-order.ts';
import type { ToolDef, ToolOutput } from '../contracts/tool.ts';
import { isUuid } from '../shared/guards.ts';
import type { ReadToolDeps } from './graph-read-contracts.ts';
import { renderHits, renderSearchHitsWithChildren, visibleGraphItems } from './graph-hit-rendering.ts';
import {
  IDS_ARG,
  PAGE_NAME_ARG,
  PROPERTIES_ARG,
  RESULT_LIMIT,
  SHOWN_IDS_ARG,
  limitArg,
  limitOf,
  linesOutput,
  propertyView,
  quotedArgument,
  readRun,
  wantsIds,
  withheldFrom,
  withImages,
} from './graph-read-request.ts';
import type { ReadRequest, ResultLimit } from './graph-read-request.ts';
import {
  buildTree,
  hiddenRefTargets,
  nodeIdTag,
  notFoundPage,
  outlineLines,
  propertyLines,
  tagSuffix,
  timestampLines,
  titleOf,
  visibleOutline,
} from './graph-read-rendering.ts';
import type { OutlineItem } from './graph-read-rendering.ts';
import { objectInput, blockUuid } from './input-schema.ts';
import { argInt, argString, ToolInputError } from './tool-contracts.ts';
import { TOOL_ERROR } from './tool-errors.ts';
import { SEARCH_TEXT } from './word-search-constants.ts';
import { missingWords, WordRanking, wordQuery } from './word-search.ts';
import type { ShownBlock, WordQuery } from './word-search.ts';

const MAX_TITLE_CHARS = 300;

/** Reads that return note text: block search, page and block outlines, backlinks. */
export function outlineTools(dependencies: ReadToolDeps): ToolDef[] {
  return [
    searchBlocksTool(dependencies),
    searchPagesTool(dependencies),
    getPageTool(dependencies),
    getBlockTool(dependencies),
    getBacklinksTool(dependencies),
  ];
}

function searchBlocksTool(dependencies: ReadToolDeps): ToolDef {
  return {
    name: 'search_blocks',
    kind: 'read',
    description: SEARCH_TEXT.description,
    inputSchema: objectInput(
      {
        query: { type: 'string', description: SEARCH_TEXT.query },
        ...PERIOD_ARGS,
        offset: OFFSET_ARG,
        limit: limitArg(RESULT_LIMIT.search),
        properties: PROPERTIES_ARG,
        include_ids: SHOWN_IDS_ARG,
      },
      ['query'],
    ),
    label: (args) => `searching ${quotedArgument(args.query)}`,
    run: readRun(dependencies, searchBlocks, { withOwnChats: true }),
  };
}

// The plugin supplies order only. Both runtimes fetch and render the live graph with their own collector.
async function indexedBlocks(request: ReadRequest, query: WordQuery, limit: number): Promise<ToolOutput | null> {
  const { toolContext, dependencies, args } = request;
  const offset = argInt(args, 'offset', { min: 0, max: Number.MAX_SAFE_INTEGER, fallback: 0 });
  const result = await dependencies.lexical?.({
    query: query.phrase,
    include: [...new Set([...EXCLUDED_NOTE_PAGES, ...PANEL_ONLY_PAGES])].filter(
      (title) => !withheldFrom(toolContext, dependencies).includes(title),
    ),
    locality: toolContext.locality,
    offset,
    limit: limit + 1,
    signal: toolContext.signal,
  });
  toolContext.signal?.throwIfAborted();
  if (!result?.uuids.length || !result.current()) return null;

  const nodes = await dependencies.reader.byUuids(result.uuids);
  const byUuid = new Map(nodes.map((node) => [node.uuid?.toLowerCase(), node]));
  const ordered = result.uuids.flatMap((uuid) => byUuid.get(uuid) ?? []);
  // The worker already skipped the preceding ranked rows. Keep the original offset for budget clipping.
  const page = await searchPage(
    { ...request, args: { ...args, offset: 0 } },
    ordered.map((node) => node.id),
    { limit, loaded: ordered, withChats: true },
  );
  if (page.continuation.length) page.continuation = [`Next offset: ${offset + limit}`];
  if (!page.nodes.length || !result.current()) return null;

  const output = await wordResults(request, page, { query, limit });
  return result.current() ? output : null;
}

/** The user may have set fewer results for one search in this chat. */
function wordSearchLimit({ toolContext }: ReadRequest): ResultLimit {
  const { max, fallback } = RESULT_LIMIT.search;
  const allowed = Math.min(max, toolContext.searchLimits?.wordResults ?? max);
  return { max: allowed, fallback: Math.min(allowed, fallback) };
}

function useIndex({ toolContext, dependencies }: ReadRequest) {
  return (
    !!dependencies.lexical &&
    !toolContext.project &&
    !toolContext.ownChats &&
    scopedQuestion('', toolContext.searchScope) === '' &&
    withheldFrom(toolContext, dependencies).every((title) => PANEL_ONLY_PAGES.includes(title))
  );
}

async function searchBlocks(request: ReadRequest): Promise<ToolOutput> {
  const { args, dependencies } = request;
  const query = wordQuery(argString(args, 'query', { required: true, max: 500 }));
  const limit = limitOf(request, wordSearchLimit(request));
  const period = searchPeriod(args);

  if (!period && query.words.length && useIndex(request)) {
    const indexed = await indexedBlocks(request, query, limit);
    if (indexed) return indexed;
  }

  const ranking = await WordRanking.of(dependencies.reader, query, (ids) => readShownBlocks(request, ids));
  const shownText = new Map<number, string>();
  const page = await searchPage(request, ranking.ids, {
    limit,
    withChats: true,
    rank: async (batch, nextId) => {
      const inScope = batch.filter(
        (node) => !isPage(node) && inSearchScope(node, period, (owner) => request.collector.isVisible(owner, [])),
      );
      const blocks = await shownBlocks(request, inScope);
      for (const { node, text } of blocks) shownText.set(node.id, text);
      return ranking.add(blocks, nextId);
    },
  });
  return wordResults(request, page, { query, limit, shownText });
}

type WordResults = { query: WordQuery; limit: number; shownText?: Map<number, string> };

async function wordResults(request: ReadRequest, page: SearchPage, { query, limit, shownText }: WordResults) {
  const childrenByParentId = await childrenOf(request.dependencies, page.nodes);
  const showDates = Boolean(
    request.toolContext.searchScope ?? request.args.date_field ?? request.args.from ?? request.args.to,
  );
  const options = { limit, view: propertyView(request), includeIds: wantsIds(request, true) };
  return pageOutput(request, page, {
    render: async (session, nodes) => [
      ...missingNote(query, shownText ? nodes.map(({ id }) => shownText.get(id) ?? '') : []),
      ...(await renderSearchHitsWithChildren(session, { query, nodes, childrenByParentId, showDates }, options)),
    ],
    emptyText: 'No matching blocks.',
  });
}

/** Tells the model which of its words no result has, so that it can look for them in another way. */
function missingNote(query: WordQuery, texts: readonly string[]): string[] {
  const missing = texts.length > 0 ? missingWords(query, texts) : [];
  return missing.length > 0 ? [SEARCH_TEXT.missing(missing)] : [];
}

/** A DB match on a private link must not expose a public block, even through the continuation marker. */
async function visibleTextMatches(
  { dependencies, collector }: ReadRequest,
  nodes: GNode[],
  query: string,
): Promise<GNode[]> {
  const linked = nodes.filter((node) => node.refs.length > 0 || node.tags.length > 0);
  if (!linked.length) return nodes;

  const hidden = await hiddenRefTargets(dependencies, collector, linked);
  if (!hidden.size) return nodes;

  return nodes.filter((node) => {
    const title = titleOf(node, hidden);
    return !title.includes(HIDDEN_MARK) || showsWord(title, query);
  });
}

/** The text of each block as this reader sees it: names of linked pages are in it, private ones are not. */
async function shownBlocks({ dependencies, collector }: ReadRequest, nodes: readonly GNode[]): Promise<ShownBlock[]> {
  const linked = nodes.filter((node) => node.refs.length > 0 || node.tags.length > 0);
  const hidden = linked.length ? await hiddenRefTargets(dependencies, collector, linked) : new Map<number, Ref>();
  return nodes.map((node) => ({ node, text: titleOf(node, hidden) }));
}

/** Reads blocks only to look at them: they count neither as shown nor as hidden in the result. */
async function readShownBlocks(request: ReadRequest, ids: readonly number[]): Promise<ShownBlock[]> {
  request.toolContext.signal?.throwIfAborted();
  const collector = request.collector.part();
  const nodes = await request.dependencies.reader.byIds(ids);
  const visible = visibleGraphItems(collector, nodes, { limit: nodes.length, markAsSent: false });
  return shownBlocks(
    { ...request, collector },
    visible.map(({ node }) => node).filter((node) => !isPage(node)),
  );
}

/** The blocks right under each match, in page order. */
async function childrenOf({ reader }: ReadToolDeps, nodes: readonly GNode[]): Promise<Map<number, GNode[]>> {
  const children = nodes.length > 0 ? await reader.childBlocks(nodes.map((node) => node.id)) : [];
  const ordered = [...children].sort(compareByOrder);
  return new Map(nodes.map(({ id }) => [id, ordered.filter((child) => child.parentId === id)]));
}

function searchPagesTool(dependencies: ReadToolDeps): ToolDef {
  return {
    name: 'search_pages',
    kind: 'read',
    description:
      'Find pages by a part of their title. The letters have to match: when nothing is found, try a shorter part or ' +
      'another word.',
    inputSchema: objectInput(
      {
        query: { type: 'string', description: 'Part of the title, in any case' },
        offset: OFFSET_ARG,
        limit: limitArg(RESULT_LIMIT.search),
        properties: PROPERTIES_ARG,
      },
      ['query'],
    ),
    label: (args) => `searching pages ${quotedArgument(args.query)}`,
    run: readRun(dependencies, async (request) => {
      const { args } = request;
      const query = argString(args, 'query', { required: true, max: MAX_TITLE_CHARS });
      const limit = limitOf(request, RESULT_LIMIT.search);
      const { nodes: pages, continuation } = await searchPage(request, await dependencies.reader.searchPages(query), {
        limit,
        match: (nodes) => visibleTextMatches(request, nodes.filter(isPage), query),
      });
      const lines = await renderHits(request, pages, { limit, view: propertyView(request), includeIds: false });
      return linesOutput(request, [...continuation, ...lines], 'No matching pages.');
    }),
  };
}

function getPageTool(dependencies: ReadToolDeps): ToolDef {
  return {
    name: 'get_page',
    kind: 'read',
    description:
      'Read a page: tags, properties, dates, the whole outline, and images if you can see them. What other notes say ' +
      'about it is not here: get_backlinks lists that.',
    inputSchema: objectInput(
      {
        title: PAGE_NAME_ARG,
        depth: { type: 'integer', maximum: 20, description: 'Levels to show (default 10)' },
        properties: PROPERTIES_ARG,
        include_ids: IDS_ARG,
      },
      ['title'],
    ),
    label: (args) => `reading page ${quotedArgument(args.title, MAX_TITLE_CHARS)}`,
    run: readRun(dependencies, getPage),
  };
}

async function getPage(request: ReadRequest): Promise<ToolOutput> {
  const { args, dependencies, collector } = request;
  const title = argString(args, 'title', { required: true, max: MAX_TITLE_CHARS });
  const maxDepth = argInt(args, 'depth', { min: 1, max: 20, fallback: 10 });
  const page = await pageByTitleOrDay(dependencies.reader, title, (found) => collector.canOpen(found, []));
  return page ? pageOutline(request, page, maxDepth) : notFoundPage(title);
}

export type PageOutline = { page: GNode; items: OutlineItem[] };

/** What the requester may see of a page. `blocks` are all of its blocks. */
export function visiblePage(
  { collector }: ReadRequest,
  { page, blocks }: { page: GNode; blocks: GNode[] },
  maxDepth: number,
): PageOutline {
  collector.markSent(page);
  return { page, items: visibleOutline(buildTree(page, blocks), { id: page.id, chain: [page], maxDepth }, collector) };
}

/** The page's own properties are always shown in full: one short list, often what was asked. */
export function pageLines(request: ReadRequest, { page, items }: PageOutline, hiddenRefs: Map<number, Ref>): string[] {
  const includeIds = wantsIds(request);
  const body = outlineLines(items, hiddenRefs, outlineOptions(request));
  return [
    `Page "${titleOf(page, hiddenRefs)}"${tagSuffix(page, hiddenRefs)}${nodeIdTag(page, includeIds)}`,
    ...propertyLines(page, '', hiddenRefs),
    ...timestampLines(page, ''),
    ...(body.length > 0 ? body : ['(no visible blocks)']),
  ];
}

function outlineOptions(request: ReadRequest) {
  return {
    view: propertyView(request),
    includeIds: wantsIds(request),
    fullText: request.collector.budget !== undefined,
  };
}

async function pageOutline(request: ReadRequest, page: GNode, maxDepth: number): Promise<ToolOutput> {
  const { dependencies, collector } = request;
  const outline = visiblePage(request, { page, blocks: await dependencies.reader.pageBlocks(page.id) }, maxDepth);
  const nodes = [page, ...outline.items.map((item) => item.node)];
  const hiddenRefs = await hiddenRefTargets(dependencies, collector, nodes);
  return withImages(request, collector.output(pageLines(request, outline, hiddenRefs).join('\n')), nodes);
}

function getBlockTool(dependencies: ReadToolDeps): ToolDef {
  return {
    name: 'get_block',
    kind: 'read',
    description:
      'Read one block: its page, properties, images if you can see them, and everything nested under it, such as the ' +
      'answer under a question.',
    inputSchema: objectInput(
      {
        uuid: blockUuid('Block id from [id:...] in a result'),
        depth: { type: 'integer', maximum: 20, description: 'Levels to show (default 5)' },
        properties: { type: 'boolean', description: 'Also show property values of nested blocks' },
        include_ids: IDS_ARG,
      },
      ['uuid'],
    ),
    label: () => 'reading a block',
    run: readRun(dependencies, getBlock),
  };
}

async function getBlock(request: ReadRequest): Promise<ToolOutput> {
  const { args, dependencies, collector } = request;
  const uuid = argString(args, 'uuid', { required: true, max: 64 });
  if (!isUuid(uuid)) throw new ToolInputError(TOOL_ERROR.blockUuid);

  const depth = argInt(args, 'depth', { min: 1, max: 20, fallback: 5 });
  const node = (await dependencies.reader.byUuids([uuid]))[0];
  const notFoundBlock = plainOutput(`No block with id ${uuid}.`);
  if (!node || node.createdFromProperty !== null) return notFoundBlock;

  // A hidden page answers like a missing block: its title must not come back with the id.
  if (!collector.canOpen(node, chainOf(node))) return notFoundBlock;

  return isPage(node) ? pageOutline(request, node, depth) : blockOutline(request, node, depth);
}

async function blockOutline(request: ReadRequest, block: GNode, maxDepth: number): Promise<ToolOutput> {
  const { dependencies, collector } = request;
  const parents = chainOf(block);
  const page = parents.at(-1) as GNode;
  collector.markSent(block);
  const tree = buildTree(page, await dependencies.reader.pageBlocks(page.id));
  const children = visibleOutline(tree, { id: block.id, chain: [block, ...parents], maxDepth }, collector);
  const nodes = [block, ...children.map((item) => item.node)];
  const hiddenRefs = await hiddenRefTargets(dependencies, collector, nodes);
  const options = outlineOptions(request);
  const lines = [
    `On page "${titleOf(page, hiddenRefs)}"`,
    ...outlineLines([{ node: block, depth: 0 }], hiddenRefs, { ...options, view: 'values' }),
    ...timestampLines(block, ''),
    ...outlineLines(children, hiddenRefs, { ...options, indent: '  ' }),
  ];
  return withImages(request, collector.output(lines.join('\n')), nodes);
}

function getBacklinksTool(dependencies: ReadToolDeps): ToolDef {
  return {
    name: 'get_backlinks',
    kind: 'read',
    description:
      'List the blocks that link to a page, or have it as a tag or property value, newest first, each with its path ' +
      'and id. This is where any one thing comes up, be it a concept, law, pattern, tool, person, project or day: its ' +
      'history, later corrections and what depends on it.',
    inputSchema: objectInput(
      {
        title: PAGE_NAME_ARG,
        offset: OFFSET_ARG,
        limit: limitArg(RESULT_LIMIT.search),
        properties: PROPERTIES_ARG,
        include_ids: SHOWN_IDS_ARG,
      },
      ['title'],
    ),
    label: (args) => `finding links to ${quotedArgument(args.title)}`,
    run: readRun(dependencies, getBacklinks),
  };
}

async function getBacklinks(request: ReadRequest): Promise<ToolOutput> {
  const { args, dependencies, collector } = request;
  const title = argString(args, 'title', { required: true, max: MAX_TITLE_CHARS });
  const limit = limitOf(request, RESULT_LIMIT.search);
  const page = await pageByTitleOrDay(dependencies.reader, title, (found) => collector.canOpen(found, []));
  if (!page) return notFoundPage(title);

  const links = newestFirst(await dependencies.reader.backlinks(page.id, Number.MAX_SAFE_INTEGER), (source) =>
    collector.isVisible(source, []),
  );
  const found = await searchPage(
    request,
    links.map((node) => node.id),
    { limit, loaded: links },
  );
  const options = { limit, view: propertyView(request), includeIds: wantsIds(request, true), withPath: true };
  return pageOutput(request, found, {
    render: (session, linkingBlocks) => renderHits(session, linkingBlocks, options),
    emptyText: `No blocks link to "${title}".`,
  });
}

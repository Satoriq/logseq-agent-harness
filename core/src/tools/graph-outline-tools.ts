import { HIDDEN_MARK, showsWord } from '../policy/privacy-redaction.ts';
import { PERIOD_ARGS, searchPeriod } from './search-period.ts';
import { inSearchScope } from './search-scope.ts';
import { OFFSET_ARG, searchPage } from './search-results.ts';
import { plainOutput } from './plain-output.ts';
import { chainOf, isPage } from '../graph/graph-entities.ts';
import type { GNode, Ref } from '../graph/graph-entities.ts';
import { compareByOrder } from '../graph/block-order.ts';
import type { ToolDef, ToolOutput } from '../contracts/tool.ts';
import { isUuid } from '../shared/guards.ts';
import type { ReadToolDeps } from './graph-read-contracts.ts';
import { renderHits, renderSearchHitsWithChildren } from './graph-hit-rendering.ts';
import {
  IDS_ARG,
  MAX_STANDARD_RESULTS,
  PROPERTIES_ARG,
  linesOutput,
  propertyView,
  quotedArgument,
  readRun,
  wantsIds,
  withImages,
} from './graph-read-request.ts';
import type { ReadRequest } from './graph-read-request.ts';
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
import { objectInput, blockUuid, limitProperty } from './input-schema.ts';
import { argInt, argString, ToolInputError } from './tool-contracts.ts';
import { TOOL_ERROR } from './tool-errors.ts';
import { SEARCH_TEXT } from './word-search-constants.ts';
import { missingWords, WordRanking, wordQuery } from './word-search.ts';
import type { ShownBlock } from './word-search.ts';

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
        limit: limitProperty(MAX_STANDARD_RESULTS, 'Max results (default 20)'),
        properties: PROPERTIES_ARG,
        include_ids: IDS_ARG,
      },
      ['query'],
    ),
    label: (args) => `searching ${quotedArgument(args.query)}`,
    run: readRun(dependencies, searchBlocks),
  };
}

async function searchBlocks(request: ReadRequest): Promise<ToolOutput> {
  const { args, dependencies } = request;
  const query = wordQuery(argString(args, 'query', { required: true, max: 500 }));
  const limit = argInt(args, 'limit', { min: 1, max: 50, fallback: 20 });
  const period = searchPeriod(args);
  const ranking = await WordRanking.of(dependencies.reader, query);
  const shownText = new Map<number, string>();
  const { nodes, continuation } = await searchPage(request, ranking.ids, {
    limit,
    rank: async (batch, nextId) => {
      const inScope = batch.filter(
        (node) => !isPage(node) && inSearchScope(node, period, (page) => request.collector.isVisible(page, [])),
      );
      const blocks = await shownBlocks(request, inScope);
      for (const { node, text } of blocks) shownText.set(node.id, text);
      return ranking.add(blocks, nextId);
    },
  });
  const childrenByParentId = await childrenOf(dependencies, nodes);
  const lines = await renderSearchHitsWithChildren(
    request,
    { nodes, childrenByParentId, showDates: Boolean(period ?? request.toolContext.searchScope ?? args.date_field) },
    { limit, view: propertyView(request), includeIds: wantsIds(request, true) },
  );
  const missing = nodes.length
    ? missingWords(
        query,
        nodes.map(({ id }) => shownText.get(id) ?? ''),
      )
    : [];
  const notes = [...(missing.length ? [SEARCH_TEXT.missing(missing)] : []), ...continuation];
  return linesOutput(request, [...notes, ...lines], 'No matching blocks.');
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
    description: 'Search page titles.',
    inputSchema: objectInput(
      {
        query: { type: 'string' },
        offset: OFFSET_ARG,
        limit: limitProperty(MAX_STANDARD_RESULTS),
        properties: PROPERTIES_ARG,
      },
      ['query'],
    ),
    label: (args) => `searching pages ${quotedArgument(args.query)}`,
    run: readRun(dependencies, async (request) => {
      const { args } = request;
      const query = argString(args, 'query', { required: true, max: 300 });
      const limit = argInt(args, 'limit', { min: 1, max: 50, fallback: 20 });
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
      'Read a page outline; children are included in this result. Use include_ids:true only for an exact follow-up. ' +
      'Visible local assets may be returned as MCP images.',
    inputSchema: objectInput(
      {
        title: { type: 'string', description: 'Exact page title (case-insensitive)' },
        depth: { type: 'integer', minimum: 1, maximum: 20, description: 'Outline depth (default 10)' },
        properties: PROPERTIES_ARG,
        include_ids: IDS_ARG,
      },
      ['title'],
    ),
    label: (args) => `reading page ${quotedArgument(args.title)}`,
    run: readRun(dependencies, getPage),
  };
}

async function getPage(request: ReadRequest): Promise<ToolOutput> {
  const { args, dependencies, collector } = request;
  const title = argString(args, 'title', { required: true, max: 300 });
  const maxDepth = argInt(args, 'depth', { min: 1, max: 20, fallback: 10 });
  const page = await dependencies.reader.pageByTitle(title);
  if (!page || !collector.canOpen(page, [])) return notFoundPage(title);

  return pageOutline(request, page, maxDepth);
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
      'Read one block and its children. Use include_ids:true only for an exact follow-up. Visible local assets may be returned as MCP images.',
    inputSchema: objectInput(
      {
        uuid: blockUuid('Block uuid, e.g. from [id:...]'),
        depth: { type: 'integer', minimum: 1, maximum: 20, description: 'Child depth (default 5)' },
        properties: {
          type: 'boolean',
          description: 'Include property values of the children too (the block itself always shows them)',
        },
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
      'List blocks that reference a page (linked references). Results include block IDs by default for direct follow-up reads.',
    inputSchema: objectInput(
      {
        title: { type: 'string' },
        offset: OFFSET_ARG,
        limit: limitProperty(MAX_STANDARD_RESULTS),
        properties: PROPERTIES_ARG,
        include_ids: IDS_ARG,
      },
      ['title'],
    ),
    label: (args) => `finding links to ${quotedArgument(args.title)}`,
    run: readRun(dependencies, async (request) => {
      const { args, collector } = request;
      const title = argString(args, 'title', { required: true, max: 300 });
      const limit = argInt(args, 'limit', { min: 1, max: 50, fallback: 20 });
      const page = await dependencies.reader.pageByTitle(title);
      if (!page || !collector.canOpen(page, [])) return notFoundPage(title);

      const links = await dependencies.reader.backlinks(page.id, Number.MAX_SAFE_INTEGER);
      const { nodes: linkingBlocks, continuation } = await searchPage(
        request,
        links.map((node) => node.id),
        { limit, loaded: links },
      );
      const options = { limit, view: propertyView(request), includeIds: wantsIds(request, true) };
      const lines = await renderHits(request, linkingBlocks, options);
      return linesOutput(request, [...continuation, ...lines], `No blocks link to "${title}".`);
    }),
  };
}

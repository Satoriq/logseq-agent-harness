import { OFFSET_ARG, pageOutput, searchPage, type Candidates } from './search-results.ts';
import { isPage } from '../graph/graph-entities.ts';
import type { ToolDef, ToolOutput } from '../contracts/tool.ts';
import { ACCESS_PROPERTY } from '../policy/privacy-policy.ts';
import type { ReadToolDeps } from './graph-read-contracts.ts';
import { filterNames } from './graph-read-filters.ts';
import { discoveryKind, renderDiscovery, renderHits } from './graph-hit-rendering.ts';
import {
  IDS_ARG,
  PROPERTIES_ARG,
  RESULT_LIMIT,
  limitArg,
  limitOf,
  propertyView,
  quotedArgument,
  readRun,
  wantsIds,
} from './graph-read-request.ts';
import type { ReadRequest } from './graph-read-request.ts';
import { clipText } from './graph-read-rendering.ts';
import { objectInput } from './input-schema.ts';
import { displayText } from '../shared/text-format.ts';
import { STATUS_ARG, statusFilter } from './task-status-filter.ts';
import { argBool, argString } from './tool-contracts.ts';

const MAX_STATUS_LABEL_CHARS = 20;

export function yesterdayBlocksTool(dependencies: ReadToolDeps): ToolDef {
  return {
    name: 'list_yesterday_blocks',
    kind: 'read',
    description:
      'List what was written yesterday on any page, in the order written. The first line says whether that is all.',
    inputSchema: objectInput({ offset: OFFSET_ARG, limit: limitArg(RESULT_LIMIT.yesterday) }),
    label: () => "reading yesterday's blocks",
    run: readRun(dependencies, async (request) => {
      const limit = limitOf(request, RESULT_LIMIT.yesterday);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const yesterday = new Date(today);
      yesterday.setDate(today.getDate() - 1);
      const ids = await dependencies.reader.blockIdsCreatedBetween(yesterday.getTime(), today.getTime());
      ids.sort((a, b) => a - b);
      const { nodes, continuation } = await searchPage(request, ids, {
        limit,
        match: (batch) => batch.filter((node) => !isPage(node)),
      });
      const lines = await renderHits(request, nodes, { limit, view: 'off', includeIds: false });
      const status = continuation[0] ?? 'Complete';
      return request.collector.output([status, ...lines].join('\n'));
    }),
  };
}

export function listTasksTool(dependencies: ReadToolDeps): ToolDef {
  return {
    name: 'list_tasks',
    kind: 'read',
    description:
      'List the tasks of all pages, each with its status and page. For a period, use find_by_property with "deadline" ' +
      'or "scheduled".',
    inputSchema: objectInput({
      status: STATUS_ARG,
      offset: OFFSET_ARG,
      limit: limitArg(RESULT_LIMIT.tasks),
      properties: PROPERTIES_ARG,
      include_ids: IDS_ARG,
    }),
    label: (args) =>
      args.status ? `listing ${clipText(displayText(args.status), MAX_STATUS_LABEL_CHARS)} tasks` : 'listing tasks',
    run: readRun(dependencies, async (request) => {
      const status = argString(request.args, 'status', { required: false, max: 40 });
      const isWanted = statusFilter(status);
      const limit = limitOf(request, RESULT_LIMIT.tasks);
      const taskIds = await dependencies.reader.withProperty('logseq.property/status', Number.MAX_SAFE_INTEGER);
      const page = await searchPage(request, taskIds, {
        limit,
        match: (nodes) => nodes.filter((node) => isWanted(node.status)),
      });
      const options = { limit, view: propertyView(request), includeIds: wantsIds(request) };
      return pageOutput(request, page, {
        render: (session, tasks) => renderHits(session, tasks, options),
        emptyText: status === undefined ? 'No tasks.' : `No tasks with the status ${quotedArgument(status)}.`,
      });
    }),
  };
}

export function listPagesTool(dependencies: ReadToolDeps): ToolDef {
  return {
    name: 'list_pages',
    kind: 'read',
    description: 'List the pages, last changed first.',
    inputSchema: objectInput({
      journal_only: { type: 'boolean', description: 'Only journal days' },
      offset: OFFSET_ARG,
      limit: limitArg(RESULT_LIMIT.names),
      properties: PROPERTIES_ARG,
    }),
    label: (args) => (args.journal_only ? 'listing journals' : 'listing pages'),
    run: readRun(dependencies, async (request) => {
      const { args } = request;
      const journalOnly = argBool(args, 'journal_only', false);
      const limit = limitOf(request, RESULT_LIMIT.names);
      const page = await searchPage(request, (options) => dependencies.reader.listPages({ ...options, journalOnly }), {
        limit,
        match: (nodes) => nodes.filter(isPage),
      });
      const options = { limit, view: propertyView(request), includeIds: false };
      return pageOutput(request, page, {
        render: (session, pages) => renderHits(session, pages, options),
        emptyText: 'No pages.',
      });
    }),
  };
}

export function listTagsTool(dependencies: ReadToolDeps): ToolDef {
  return {
    name: 'list_tags',
    kind: 'read',
    description: 'List the tags in alphabetical order, each with its properties.',
    inputSchema: objectInput({ offset: OFFSET_ARG, limit: limitArg(RESULT_LIMIT.names) }),
    label: () => 'listing tags',
    run: readRun(dependencies, async (request) => {
      const limit = limitOf(request, RESULT_LIMIT.names);
      const tagIds: Candidates = (options) => dependencies.reader.listTags(options);
      return tagsOutput(request, { tagIds, limit, emptyText: 'No visible tags.' });
    }),
  };
}

export function searchTagsTool(dependencies: ReadToolDeps): ToolDef {
  return {
    name: 'search_tags',
    kind: 'read',
    description: 'Find tags by a part of their name. list_nodes then lists what has a tag.',
    inputSchema: objectInput(
      {
        query: { type: 'string', description: 'Part of the name, without #' },
        offset: OFFSET_ARG,
        limit: limitArg(RESULT_LIMIT.search),
      },
      ['query'],
    ),
    label: (args) => `searching tags ${quotedArgument(args.query)}`,
    run: readRun(dependencies, async (request) => {
      const query = argString(request.args, 'query', { required: true, max: 300 });
      const limit = limitOf(request, RESULT_LIMIT.search);
      const tagIds = await dependencies.reader.searchTags(query);
      return tagsOutput(request, { tagIds, limit, emptyText: 'No matching visible tags.' });
    }),
  };
}

async function tagsOutput(
  request: ReadRequest,
  { tagIds, limit, emptyText }: { tagIds: Candidates; limit: number; emptyText: string },
): Promise<ToolOutput> {
  const page = await searchPage(request, tagIds, {
    limit,
    isSchema: true,
    match: (nodes) => nodes.filter((node) => discoveryKind(node) === 'tag'),
  });
  const options = { limit, includeIds: false };
  return pageOutput(request, page, { render: (session, tags) => renderDiscovery(session, tags, options), emptyText });
}

export function listNodesTool(dependencies: ReadToolDeps): ToolDef {
  return {
    name: 'list_nodes',
    kind: 'read',
    description:
      'List all pages and blocks with certain tags or properties, such as every book or meeting, last changed first. ' +
      'Without a filter: what was changed last.',
    inputSchema: objectInput({
      tags: {
        type: 'array',
        items: { type: 'string' },
        description: 'Has all of these tags (up to 10, without #)',
      },
      properties: {
        type: 'array',
        items: { type: 'string' },
        description: 'Has all of these properties (up to 10 names)',
      },
      offset: OFFSET_ARG,
      limit: limitArg(RESULT_LIMIT.names),
      include_ids: IDS_ARG,
    }),
    label: () => 'listing graph nodes',
    run: readRun(dependencies, listNodes),
  };
}

async function listNodes(request: ReadRequest): Promise<ToolOutput> {
  const { args, dependencies } = request;
  const limit = limitOf(request, RESULT_LIMIT.names);
  const tags = filterNames(args.tags, 'tags');
  const properties = filterNames(args.properties, 'properties');
  const nodeIds: Candidates = (options) =>
    dependencies.reader.listNodes({
      ...options,
      ...(tags ? { tags } : {}),
      ...(properties ? { properties } : {}),
    });
  // `list_nodes` can include property entities. Keep the access-control property out just
  // like list/search_properties, rather than letting this broad discovery route reveal it.
  const page = await searchPage(request, nodeIds, {
    limit,
    match: (nodes) =>
      nodes.filter((node) => discoveryKind(node) !== 'property' || node.title.toLowerCase() !== ACCESS_PROPERTY),
  });
  const options = { limit, includeIds: wantsIds(request) };
  return pageOutput(request, page, {
    render: (session, nodes) => renderDiscovery(session, nodes, options),
    emptyText: 'No visible nodes.',
  });
}

import { OFFSET_ARG, searchPage, type Candidates } from './search-results.ts';
import { isPage } from '../graph/graph-entities.ts';
import type { ToolDef, ToolOutput } from '../contracts/tool.ts';
import { ACCESS_PROPERTY } from '../policy/privacy-policy.ts';
import type { ReadToolDeps } from './graph-read-contracts.ts';
import { filterNames } from './graph-read-filters.ts';
import { discoveryKind, renderDiscovery, renderHits } from './graph-hit-rendering.ts';
import {
  IDS_ARG,
  MAX_DISCOVERY_RESULTS,
  MAX_STANDARD_RESULTS,
  PROPERTIES_ARG,
  linesOutput,
  propertyView,
  quotedArgument,
  readRun,
  wantsIds,
} from './graph-read-request.ts';
import type { ReadRequest } from './graph-read-request.ts';
import { clipText } from './graph-read-rendering.ts';
import { objectInput, limitProperty } from './input-schema.ts';
import { displayText } from '../shared/text-format.ts';
import { argBool, argInt, argString, ToolInputError } from './tool-contracts.ts';

const STATUS_NAME = /^[A-Za-z-]+$/;
const MAX_STATUS_LABEL_CHARS = 20;

export function yesterdayBlocksTool(dependencies: ReadToolDeps): ToolDef {
  return {
    name: 'list_yesterday_blocks',
    kind: 'read',
    description:
      'Read blocks created yesterday (local calendar day) across all pages. Follow Next offset until complete.',
    inputSchema: objectInput({
      offset: { type: 'integer', minimum: 0 },
      limit: limitProperty(MAX_STANDARD_RESULTS, 'Batch size, default 30. Reduce if truncated.'),
    }),
    label: () => "reading yesterday's blocks",
    run: readRun(dependencies, async (request) => {
      const limit = argInt(request.args, 'limit', { min: 1, max: MAX_STANDARD_RESULTS, fallback: 30 });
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
    description: 'List tasks, optionally by status (e.g. todo, doing, done).',
    inputSchema: objectInput({
      offset: OFFSET_ARG,
      status: { type: 'string', description: 'todo, doing, done, ...' },
      limit: limitProperty(MAX_STANDARD_RESULTS),
      properties: PROPERTIES_ARG,
      include_ids: IDS_ARG,
    }),
    label: (args) =>
      args.status ? `listing ${clipText(displayText(args.status), MAX_STATUS_LABEL_CHARS)} tasks` : 'listing tasks',
    run: readRun(dependencies, async (request) => {
      const { args } = request;
      const status = argString(args, 'status', { required: false, max: 40 });

      if (status !== undefined && !STATUS_NAME.test(status)) {
        throw new ToolInputError('"status" must be a word like todo');
      }

      const limit = argInt(args, 'limit', { min: 1, max: 50, fallback: 20 });
      const taskIds = await dependencies.reader.withProperty('logseq.property/status', Number.MAX_SAFE_INTEGER);
      const { nodes: tasks, continuation } = await searchPage(request, taskIds, {
        limit,
        match: (nodes) => nodes.filter((node) => !status || node.status?.toLowerCase() === status.toLowerCase()),
      });
      const options = { limit, view: propertyView(request), includeIds: wantsIds(request) };
      return linesOutput(request, [...continuation, ...(await renderHits(request, tasks, options))], 'No tasks.');
    }),
  };
}

export function listPagesTool(dependencies: ReadToolDeps): ToolDef {
  return {
    name: 'list_pages',
    kind: 'read',
    description: 'List recently updated pages, or only journal pages.',
    inputSchema: objectInput({
      journal_only: { type: 'boolean' },
      offset: OFFSET_ARG,
      limit: limitProperty(MAX_DISCOVERY_RESULTS),
      properties: PROPERTIES_ARG,
    }),
    label: (args) => (args.journal_only ? 'listing journals' : 'listing pages'),
    run: readRun(dependencies, async (request) => {
      const { args } = request;
      const journalOnly = argBool(args, 'journal_only', false);
      const limit = argInt(args, 'limit', { min: 1, max: 100, fallback: 30 });
      const { nodes: pages, continuation } = await searchPage(
        request,
        (options) => dependencies.reader.listPages({ ...options, journalOnly }),
        { limit, match: (nodes) => nodes.filter(isPage) },
      );
      const lines = await renderHits(request, pages, { limit, view: propertyView(request), includeIds: false });
      return linesOutput(request, [...continuation, ...lines], 'No pages.');
    }),
  };
}

export function listTagsTool(dependencies: ReadToolDeps): ToolDef {
  return {
    name: 'list_tags',
    kind: 'read',
    description: 'List tag names and their visible schemas. Results remain filtered by the privacy rules.',
    inputSchema: objectInput({ offset: OFFSET_ARG, limit: limitProperty(MAX_DISCOVERY_RESULTS) }),
    label: () => 'listing tags',
    run: readRun(dependencies, async (request) => {
      const limit = argInt(request.args, 'limit', { min: 1, max: 100, fallback: 50 });
      const tagIds: Candidates = (options) => dependencies.reader.listTags(options);
      return tagsOutput(request, { tagIds, limit, emptyText: 'No visible tags.' });
    }),
  };
}

export function searchTagsTool(dependencies: ReadToolDeps): ToolDef {
  return {
    name: 'search_tags',
    kind: 'read',
    description: 'Search tag names by word. Results remain filtered by the privacy rules.',
    inputSchema: objectInput(
      { offset: OFFSET_ARG, query: { type: 'string' }, limit: limitProperty(MAX_STANDARD_RESULTS) },
      ['query'],
    ),
    label: (args) => `searching tags ${quotedArgument(args.query)}`,
    run: readRun(dependencies, async (request) => {
      const query = argString(request.args, 'query', { required: true, max: 300 });
      const limit = argInt(request.args, 'limit', { min: 1, max: 50, fallback: 20 });
      const tagIds = await dependencies.reader.searchTags(query);
      return tagsOutput(request, { tagIds, limit, emptyText: 'No matching visible tags.' });
    }),
  };
}

async function tagsOutput(
  request: ReadRequest,
  { tagIds, limit, emptyText }: { tagIds: Candidates; limit: number; emptyText: string },
): Promise<ToolOutput> {
  const { nodes: tags, continuation } = await searchPage(request, tagIds, {
    limit,
    isSchema: true,
    match: (nodes) => nodes.filter((node) => discoveryKind(node) === 'tag'),
  });
  const lines = await renderDiscovery(request, tags, { limit, includeIds: false });
  return linesOutput(request, [...continuation, ...lines], emptyText);
}

export function listNodesTool(dependencies: ReadToolDeps): ToolDef {
  return {
    name: 'list_nodes',
    kind: 'read',
    description:
      'List recently changed pages, blocks, tags and property nodes, optionally filtered by tag or property. This stays privacy-filtered; use normal reads for content.',
    inputSchema: objectInput({
      tags: { type: 'array', items: { type: 'string' }, description: 'Up to 10 tags, without # (all must match)' },
      properties: {
        type: 'array',
        items: { type: 'string' },
        description: 'Up to 10 property names (all must exist)',
      },
      offset: OFFSET_ARG,
      limit: limitProperty(MAX_DISCOVERY_RESULTS),
      include_ids: IDS_ARG,
    }),
    label: () => 'listing graph nodes',
    run: readRun(dependencies, listNodes),
  };
}

async function listNodes(request: ReadRequest): Promise<ToolOutput> {
  const { args, dependencies } = request;
  const limit = argInt(args, 'limit', { min: 1, max: 100, fallback: 30 });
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
  const { nodes: ordinaryNodes, continuation } = await searchPage(request, nodeIds, {
    limit,
    match: (nodes) =>
      nodes.filter((node) => discoveryKind(node) !== 'property' || node.title.toLowerCase() !== ACCESS_PROPERTY),
  });
  const lines = await renderDiscovery(request, ordinaryNodes, { limit, includeIds: wantsIds(request) });
  return linesOutput(request, [...continuation, ...lines], 'No visible nodes.');
}

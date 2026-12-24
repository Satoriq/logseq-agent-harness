import type { GNode } from '../graph/graph-entities.ts';
import type { ProjectMembers } from '../projects/project-members.ts';
import { visibleGraphItems } from './graph-hit-rendering.ts';
import type { ReadRequest } from './graph-read-request.ts';
import { inSearchScope } from './search-scope.ts';
import { argInt } from './tool-contracts.ts';

export const OFFSET_ARG = {
  type: 'integer',
  minimum: 0,
  description: 'Continue at the Next offset from the previous result. Keep the same filters.',
} as const;
const READ_BATCH = 100;

export type SearchPage = { nodes: GNode[]; continuation: string[] };
/** `isSchema`: tags are the graph's own words, so a chat's project doesn't limit them. */
type SearchOptions = { limit: number; match?: Match; rank?: Rank; loaded?: readonly GNode[]; isSchema?: boolean };
/** `isComplete`: nothing that is still to come can match. */
export type Matches = { nodes: readonly GNode[]; isComplete: boolean };
type Match = (nodes: GNode[]) => GNode[] | Promise<GNode[]>;
/** Like `match`, for ids in the order of how well they fit. It can hold a node back until a later batch. */
type Rank = (nodes: GNode[], nextId: number | undefined) => Promise<Matches>;
type Batch = { ids: number[]; nextId?: number | undefined };

export type Candidates = readonly number[] | ((page: { limit: number; offset?: number }) => Promise<number[]>);

/** Request only as many CLI batches as needed. SDK searches return the complete ID list in one call. */
async function* batches(request: ReadRequest, ids: Candidates): AsyncGenerator<Batch> {
  if (typeof ids !== 'function' || !request.dependencies.reader.supportsListOffsets) {
    const all = typeof ids === 'function' ? await ids({ limit: Number.MAX_SAFE_INTEGER }) : ids;
    const unique = [...new Set(all)];

    for (let end = READ_BATCH; end < unique.length + READ_BATCH; end += READ_BATCH) {
      yield { ids: unique.slice(end - READ_BATCH, end), nextId: unique[end] };
    }

    return;
  }

  const seen = new Set<number>();

  for (let offset = 0; ; offset += READ_BATCH) {
    const batch = await ids({ offset, limit: READ_BATCH });
    const fresh = batch.filter((id) => !seen.has(id));
    if (!fresh.length && batch.length) throw new Error('The graph did not advance to the next page of results.');

    for (const id of fresh) seen.add(id);
    yield { ids: fresh };
    if (batch.length < READ_BATCH) return;
  }
}

/** What the requester may see, inside the chosen note search and the chat's project. */
function inScopeOf(
  { collector, toolContext }: ReadRequest,
  nodes: readonly GNode[],
  members: ProjectMembers | undefined,
): GNode[] {
  return visibleGraphItems(collector, nodes, { limit: READ_BATCH, markAsSent: false })
    .map(({ node }) => node)
    .filter((node) => members?.has(node) ?? true)
    .filter((node) => inSearchScope(node, toolContext.searchScope, (page) => collector.isVisible(page, [])));
}

async function membersFor({ toolContext }: ReadRequest, isSchema = false): Promise<ProjectMembers | undefined> {
  return isSchema ? undefined : toolContext.project?.members();
}

async function matchesIn(
  visible: GNode[],
  nextId: number | undefined,
  { match, rank }: Pick<SearchOptions, 'match' | 'rank'>,
): Promise<Matches> {
  if (rank) return rank(visible, nextId);

  return { nodes: match ? await match(visible) : visible, isComplete: false };
}

/** Offset counts only matching, visible rows. Stop after one extra match so a hidden tail never implies another page. */
export async function searchPage(
  request: ReadRequest,
  ids: Candidates,
  { limit, match, rank, loaded, isSchema }: SearchOptions,
): Promise<SearchPage> {
  const { args, collector, dependencies, toolContext } = request;
  const members = await membersFor(request, isSchema);
  const offset = argInt(args, 'offset', { min: 0, max: Number.MAX_SAFE_INTEGER, fallback: 0 });
  let skip = offset;
  const nodes: GNode[] = [];
  const loadedById = loaded && new Map(loaded.map((node) => [node.id, node]));

  for await (const { ids: batchIds, nextId } of batches(request, ids)) {
    toolContext.signal?.throwIfAborted();
    const batch = loadedById
      ? batchIds.flatMap((id) => loadedById.get(id) ?? [])
      : await dependencies.reader.byIds(batchIds);
    const visible = inScopeOf(request, batch, members);
    const matches = await matchesIn(visible, nextId, { match, rank });

    for (const node of matches.nodes) {
      if (skip > 0) {
        skip -= 1;
        continue;
      }

      if (nodes.length === limit) {
        collector.markResultLimit(limit);
        return { nodes, continuation: [`Next offset: ${offset + limit}`] };
      }

      nodes.push(node);
    }

    if (matches.isComplete) break;
  }

  return { nodes, continuation: [] };
}

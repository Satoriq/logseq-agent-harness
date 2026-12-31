import { PROJECT_HEADING } from '../contracts/projects.ts';
import { isUuid } from '../shared/guards.ts';
import type { GNode } from './graph-entities-types.ts';
import { numberedSources } from './numbered-sources.ts';

/**
 * An investigation copies words from notes onto the page of its project, a summary of the journal tells them again, and
 * a comment on several blocks is about all of them. Every read gives such blocks the notes they rest on, and the privacy policy lets a reader see them only
 * when it may see each of those notes.
 */

/** Blocks the Orchestrator writes under the question of an investigation. */
export const INVESTIGATION_LABEL = { hypotheses: 'Hypotheses', findings: 'Findings' } as const;
/** How the lines start that say how it goes. They hold nothing from a note. */
export const INVESTIGATION_LINE = { status: 'Status: ', notes: 'Notes: ' } as const;

const LABELS: ReadonlySet<string> = new Set(Object.values(INVESTIGATION_LABEL));
const PLAIN_LINES = Object.values(INVESTIGATION_LINE);
/** Starts an answer, with the day after it. */
export const ANSWER_START = 'Answer, ';
const HEADING_MARK = /^#{1,6}\s+/u;
const HEADING_COLON = /:$/u;
const QUOTE_LINE = /^“[^]*”\s*\[\[([^\]]+)\]\]\s*$/u;
/** No note has this id, so what rests on it is for models on this Mac only. */
const UNKNOWN_SOURCE = '';
/** A finding can quote another investigation. Beyond this, the source counts as unreadable. */
const MAX_DEPTH = 3;

/** Reads without the sources, or this would never end. */
export type SourceReads = {
  blocksOnPages: (pageIds: readonly number[]) => Promise<GNode[]>;
  byUuids: (uuids: readonly string[]) => Promise<GNode[]>;
  /** The sources of single blocks of an investigation, by block, where they are known. Null without a record. */
  writtenFrom?: ((investigation: string) => Promise<ReadonlyMap<string, readonly string[]> | null>) | undefined;
};

type Outline = { byId: ReadonlyMap<number, GNode>; children: ReadonlyMap<number, readonly GNode[]> };
type SourcesByBlock = Map<number, readonly string[]>;

function outlineOf(blocks: readonly GNode[]): Outline {
  const children = new Map<number, GNode[]>();

  for (const block of blocks) {
    if (block.parentId === null) continue;

    const siblings = children.get(block.parentId) ?? [];
    siblings.push(block);
    children.set(block.parentId, siblings);
  }

  return { byId: new Map(blocks.map((block) => [block.id, block])), children };
}

function nameOf(block: GNode): string {
  return block.title.replace(HEADING_MARK, '').trim();
}

function childrenOf({ id }: GNode, { children }: Outline): readonly GNode[] {
  return children.get(id) ?? [];
}

/** The id of the quoted block. Empty when the link leads nowhere, which no note has. Null for any other line. */
function quotedSource({ title, refs }: GNode): string | null {
  const link = QUOTE_LINE.exec(title)?.[1]?.trim();
  if (link === undefined) return null;
  if (isUuid(link)) return link.toLowerCase();

  return refs.find((ref) => ref.title === link)?.uuid?.toLowerCase() ?? UNKNOWN_SOURCE;
}

function isInvestigationsHeading(block: GNode): boolean {
  const name = nameOf(block).replace(HEADING_COLON, '').toLowerCase();
  return block.parentId === block.pageId && name === PROJECT_HEADING.investigations.toLowerCase();
}

/** By its place or by its parts, so that one that was moved is still known. */
function investigationId(block: GNode, parent: GNode | null | undefined): number | null {
  if (parent && isInvestigationsHeading(parent)) return block.id;

  const isPart = LABELS.has(nameOf(block)) || block.title.startsWith(ANSWER_START);
  return isPart && block.parentId !== block.pageId ? block.parentId : null;
}

function quotesUnder(block: GNode, outline: Outline): string[] {
  const own = quotedSource(block);
  const below = childrenOf(block, outline).flatMap((child) => quotesUnder(child, outline));
  return own === null ? below : [own, ...below];
}

type Written = { block: GNode; quotes: readonly string[]; isByOrchestrator: boolean };

/** The blocks of an investigation that hold what a model wrote. */
function writtenBlocks(investigation: GNode, outline: Outline): Written[] {
  return childrenOf(investigation, outline).flatMap((part): Written[] => {
    if (LABELS.has(nameOf(part))) {
      return childrenOf(part, outline).map((block) => ({
        ...{ block, isByOrchestrator: true },
        quotes: quotesUnder(block, outline),
      }));
    }

    if (PLAIN_LINES.some((start) => part.title.startsWith(start))) return [];

    return [{ block: part, quotes: [], isByOrchestrator: part.title.startsWith(ANSWER_START) }];
  });
}

type Known = ReadonlyMap<string, readonly string[]>;

/** Null when the record of the investigation is lost. Without a way to ask, nothing is known about single blocks. */
async function knownSources({ uuid }: GNode, writtenFrom: SourceReads['writtenFrom']): Promise<Known | null> {
  return uuid && writtenFrom ? writtenFrom(uuid.toLowerCase()) : new Map<string, readonly string[]>();
}

/**
 * Text that isn't a finding can rest on any of them, unless it is known on which. When the record is lost, it can
 * also rest on a note that nothing here quotes.
 */
function sourcesOf({ block, quotes, isByOrchestrator }: Written, all: readonly string[], known: Known | null) {
  if (quotes.length > 0) return quotes;
  if (known === null) return isByOrchestrator ? [...all, UNKNOWN_SOURCE] : all;

  return known.get(block.uuid?.toLowerCase() ?? '') ?? all;
}

async function addInvestigation(
  found: SourcesByBlock,
  investigation: GNode,
  { outline, writtenFrom }: { outline: Outline; writtenFrom: SourceReads['writtenFrom'] },
): Promise<void> {
  const all = quotesUnder(investigation, outline);
  const known = await knownSources(investigation, writtenFrom);

  for (const written of writtenBlocks(investigation, outline)) {
    found.set(written.block.id, sourcesOf(written, all, known));
  }
}

async function sourcesOn(blocks: readonly GNode[], reads: SourceReads): Promise<SourcesByBlock> {
  const found: SourcesByBlock = new Map();
  const outline = outlineOf(blocks);
  const ids = blocks.map((block) => investigationId(block, outline.byId.get(block.parentId ?? -1)));

  for (const id of new Set(ids)) {
    const investigation = id === null ? undefined : outline.byId.get(id);
    if (investigation) await addInvestigation(found, investigation, { outline, writtenFrom: reads.writtenFrom });
  }

  for (const block of blocks) {
    const source = quotedSource(block);
    if (source !== null) found.set(block.id, [source]);

    const numbered = numberedSources(block);
    if (numbered !== null) found.set(block.id, numbered.length > 0 ? numbered : [UNKNOWN_SOURCE]);
  }

  return found;
}

/** A node and what was read above it. */
function pathOf(node: GNode): GNode[] {
  const path: GNode[] = [];
  let current: GNode | null = node;

  while (current && !path.includes(current)) {
    path.push(current);
    current = current.parent;
  }

  return path;
}

/**
 * A comment on several blocks can repeat words of any of them, so it needs access to all of them. A comment on one
 * block, or on the page, is stored under it and follows its rules already.
 *
 * An area for several blocks names at least two. With only one left, another was deleted for good, and nobody knows
 * what that one was marked with.
 */
function commentedSources({ parentId, commentedOn = [] }: GNode): string[] {
  const elsewhere = commentedOn.filter(({ id }) => id !== parentId).map(({ uuid }) => uuid);
  return elsewhere.length === 1 && commentedOn.length === 1 ? [...elsewhere, UNKNOWN_SOURCE] : elsewhere;
}

function addCommentedBlocks(found: SourcesByBlock, blocks: readonly GNode[]): void {
  for (const block of blocks) {
    const sources = commentedSources(block);
    if (sources.length > 0) found.set(block.id, [...(found.get(block.id) ?? []), ...sources]);
  }
}

/** Pages whose blocks have to be read, because a block of an investigation came without the rest of it. */
function pagesToRead(paths: readonly (readonly GNode[])[]): number[] {
  const pageIds = paths.flatMap((path) => {
    const isPart = path.some((block, index) => investigationId(block, path[index + 1]) !== null);
    const pageId = path[0]?.pageId ?? null;
    return isPart && pageId !== null ? [pageId] : [];
  });
  return [...new Set(pageIds)];
}

type Attach = { depth: number; isWholePage: boolean };

async function attach(nodes: readonly GNode[], reads: SourceReads, { depth, isWholePage }: Attach): Promise<void> {
  const paths = nodes.map(pathOf);
  const pageIds = isWholePage ? [] : pagesToRead(paths);
  const blocks = pageIds.length > 0 ? await reads.blocksOnPages(pageIds) : [];
  const onPage = new Set(blocks.map(({ id }) => id));
  const found = await sourcesOn([...blocks, ...nodes.filter(({ id }) => !onPage.has(id))], reads);
  addCommentedBlocks(found, paths.flat());
  if (found.size === 0) return;

  const uuids = [...new Set([...found.values()].flat())].filter(isUuid);
  const sources = depth < MAX_DEPTH && uuids.length > 0 ? await reads.byUuids(uuids) : [];
  await attach(sources, reads, { depth: depth + 1, isWholePage: false });
  const byUuid = new Map(sources.map((source) => [source.uuid?.toLowerCase(), source]));

  for (const block of paths.flat()) {
    const from = found.get(block.id);
    if (from) block.sources = from.map((uuid) => byUuid.get(uuid) ?? null);
  }
}

/** For the plugin, whose reads of a large page come in parts. */
export function plainReads(graph: {
  pageBlocksWithChainsComplete: (pageId: number) => Promise<GNode[]>;
  byUuids: SourceReads['byUuids'];
}): SourceReads {
  return {
    blocksOnPages: async (pageIds) =>
      (await Promise.all(pageIds.map((pageId) => graph.pageBlocksWithChainsComplete(pageId)))).flat(),
    byUuids: (uuids) => graph.byUuids(uuids),
  };
}

/** For every graph reader: call it on what was read, before anyone gets it. A whole page needs no second read. */
export async function withSources(nodes: GNode[], reads: SourceReads, isWholePage = false): Promise<GNode[]> {
  if (nodes.length > 0) await attach(nodes, reads, { depth: 0, isWholePage });

  return nodes;
}

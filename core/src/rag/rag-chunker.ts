import { inSearchScope, type SearchScope } from '../tools/search-scope.ts';
import { chainOf, isPage } from '../graph/graph-entities.ts';
import type { GNode, Ref } from '../graph/graph-entities-types.ts';
import { pictureFile } from '../graph/picture-block.ts';
import type { Locality } from '../policy/privacy-policy.ts';
import {
  GraphReadCollector,
  hiddenRefTargets,
  PICTURE_MARK,
  shownProperties,
  tagSuffix,
  titleOf,
  valueText,
} from '../tools/graph-read-rendering.ts';
import type { ReadToolDeps } from '../tools/graph-read-contracts.ts';
import { isAgentInstruction, isInsideAgentInstruction } from '../projects/agent-instruction.ts';
import type { ProjectMembers } from '../projects/project-members.ts';
import { LINE_BREAK, LINE_BREAK_CHARACTER, WHITESPACE_RUN } from '../shared/text-patterns.ts';
import { compareByOrder } from '../graph/block-order.ts';

/**
 * Browser-safe RAG chunking shared by the Orchestrator (cloud view, SQLite store)
 * and the plugin's native index (local view). Every chunk is rendered through
 * the same privacy filter and reference redaction as graph reads, and
 * `render` re-renders sources at retrieval time so a stale index can never
 * bypass privacy. Hashing is injected so this file has no Node dependency.
 */

/** Only a block's nearest ancestors go into its path. */
const MAX_BREADCRUMB_PARTS = 3;
const MAX_PATH_PART_CHARS = 90;
/** A piece ends between two words only past this share of its length. */
const MIN_BOUNDARY_SHARE = 0.55;
const MIN_CHILD_TEXT_CHARS = 12;
const MIN_BODY_CHARS = 240;
/** Room for the line breaks and the "Block: " label after the metadata. */
const PREFIX_SEPARATOR_CHARS = 10;
const ELLIPSIS_CODE_POINT = 0x2026;
const PATH_SEPARATOR_CODE_POINT = 0x203a;

export type RagSource = {
  uuid: string;
  /** Privacy-safe page / breadcrumb label rendered from the live graph. */
  label: string;
};

export type RagChunk = {
  sourceUuid: string;
  pageId: number;
  /** The block right on the page that holds this one: one meeting, one decision list, one journal line. */
  itemId: number;
  ordinal: number;
  sourceHash: string;
  /** The block's own privacy-filtered words in this fragment, with their line breaks. Never persisted. */
  ownText: string;
  text: string;
  updatedAt: number;
  /** Used only in the chat receipt, not persisted in a vector store. */
  source: RagSource;
  /** The source plus any direct-child block text folded into this fragment. Never persisted. */
  contextUuids: string[];
  /** Never persisted. */
  isPicture: boolean;
};

export type RagChunkerOptions = {
  /** Hex digest of a string (SHA-256 in both runtimes). */
  hash: (text: string) => string;
  /** Which privacy view chunks are rendered for. The Orchestrator indexes the cloud view. */
  locality?: Locality;
  /** Pages this reader never gets, on top of the privacy lists. */
  withheldPages?: readonly string[];
  /** The project this reader may not leave: a line keeps its page's title, but not the lines above it. */
  limit?: ProjectMembers | undefined;
  /** See CollectorOptions. */
  chats?: ReadonlySet<string> | undefined;
};

/**
 * Retrieval works better with small, specific chunks than with giant note-sized vectors. Keep
 * the normal piece around 300 tokens, but reserve a little room for a parent's child summary.
 * Character counts cannot guarantee tokens for code or CJK text, so an embedder still has to
 * handle an over-long input by splitting it.
 */
const TARGET_CHUNK_CHARS = 1_000;
const MAX_CHUNK_CHARS = 1_500;
const CHUNK_OVERLAP_CHARS = 160;
const MAX_METADATA_CHARS = 360;
/** Incrementing this changes stored hashes and makes stores rebuild old vector layouts. */
export const RAG_CHUNK_FORMAT_VERSION = '3';

const ELLIPSIS = String.fromCodePoint(ELLIPSIS_CODE_POINT);
/** " › " (U+203A) between path parts. */
const PATH_SEPARATOR = ` ${String.fromCodePoint(PATH_SEPARATOR_CODE_POINT)} `;
const CHILD_CONTEXT_HEADING = '\n\nDirect children / answer context:\n- ';

type VisibleRagNode = { node: GNode; chain: GNode[]; uuid: string; pageId: number };

function clip(text: string, maximum: number): string {
  return text.length <= maximum ? text : `${text.slice(0, Math.max(0, maximum - 1))}${ELLIPSIS}`;
}

/** Empty for a parent the requester may not see: the path then goes on without it. */
function safeTitle(node: GNode, hiddenReferences: Map<number, Ref>): string {
  return hiddenReferences.has(node.id) ? '' : titleOf(node, hiddenReferences);
}

function sourceLabel(visible: VisibleRagNode, hiddenReferences: Map<number, Ref>): RagSource {
  return { uuid: visible.uuid.toLowerCase(), label: fullPathOf(visible, hiddenReferences) || 'Logseq block' };
}

function visibleProperties(node: GNode, hiddenReferences: Map<number, Ref>): string[] {
  const values: string[] = [];

  for (const property of shownProperties(node, hiddenReferences)) {
    // A rule for the AI says nothing about the user's notes, and every project has the same ones.
    if (isAgentInstruction(property.info)) continue;

    const rendered = property.values.map((value) => valueText(value, hiddenReferences)).filter((value) => value !== '');
    if (rendered.length > 0) values.push(`${property.info.title}: ${rendered.join(', ')}`);
  }

  return values;
}

/** The start of the first whole word from `position` on, or `position` itself inside one long word. */
function wordStart(text: string, position: number, end: number): number {
  const space = text.indexOf(' ', position - 1);
  return space >= 0 && space < end ? space + 1 : position;
}

/** Overlapping parts of at most about `maximum` characters. A part neither starts nor ends inside a word. */
export function splitBody(body: string, maximum: number): string[] {
  if (body.length <= maximum) return [body];

  // The same positions as in the body, whose line breaks the parts keep.
  const text = body.replace(LINE_BREAK, ' ');
  const pieces: string[] = [];
  let start = 0;

  while (start < text.length) {
    let end = Math.min(text.length, start + maximum);

    if (end < text.length) {
      const boundary = text.lastIndexOf(' ', end);
      if (boundary > start + Math.floor(maximum * MIN_BOUNDARY_SHARE)) end = boundary + 1;
    }

    const piece = body.slice(start, end).trim();
    if (piece) pieces.push(piece);
    if (end >= text.length) break;

    start = wordStart(text, Math.max(end - CHUNK_OVERLAP_CHARS, start + 1), end);
  }

  return pieces;
}

/** One space between words and one line break between lines. */
function normalizedLines(text: string): string {
  return text.replace(WHITESPACE_RUN, (run) => (LINE_BREAK_CHARACTER.test(run) ? '\n' : ' ')).trim();
}

function normalizedText(text: string): string {
  return text.replace(LINE_BREAK, ' ').replace(WHITESPACE_RUN, ' ').trim();
}

/** Add direct visible children to every parent fragment, without leaking hidden ones. */
function withChildSummary(
  text: string,
  children: readonly VisibleRagNode[],
  hiddenReferences: Map<number, Ref>,
): { text: string; childUuids: string[] } {
  let summary = '';
  const childUuids: string[] = [];

  for (const child of children) {
    const childText = normalizedText(titleOf(child.node, hiddenReferences));
    if (childText === '') continue;

    const prefix = summary === '' ? CHILD_CONTEXT_HEADING : '\n- ';
    const room = MAX_CHUNK_CHARS - text.length - summary.length - prefix.length;
    // A one-word fragment is less useful than leaving this parent piece clean.
    if (room < MIN_CHILD_TEXT_CHARS) break;

    const included = clip(childText, room);
    summary += `${prefix}${included}`;
    childUuids.push(child.uuid.toLowerCase());
    if (included.length < childText.length) break;
  }

  return { text: `${text}${summary}`, childUuids };
}

/** Sorts right after the preferred fragment (distance 0) and before its neighbours (distance 1). */
const BEGINNING_RANK = 0.5;

function fragmentsNearestTo(group: readonly RagChunk[], preferredOrdinal: number | undefined): RagChunk[] {
  const preferredIndex = group.findIndex((chunk) => chunk.ordinal === preferredOrdinal);
  if (group.length < 2 || preferredIndex < 0) return [...group];

  const distanceFromPreferred = (index: number): number => {
    // Preserve the beginning of a long parent immediately after a later matching fragment. Every
    // fragment carries direct-child answer context, so this is useful body context rather than
    // the only place a child answer could appear.
    const isParentBeginning = index === 0 && group[0]?.text.includes(CHILD_CONTEXT_HEADING) === true;
    if (isParentBeginning && preferredIndex > 0) return BEGINNING_RANK;

    return Math.abs(index - preferredIndex);
  };

  return group
    .map((chunk, index) => ({ chunk, index, distance: distanceFromPreferred(index) }))
    .sort((first, second) => first.distance - second.distance || second.index - first.index)
    .map(({ chunk }) => chunk);
}

function groupByParent(visibleNodes: readonly VisibleRagNode[]): Map<number, VisibleRagNode[]> {
  const childrenByParentId = new Map<number, VisibleRagNode[]>();

  for (const visible of visibleNodes) {
    const { parentId } = visible.node;
    if (parentId !== null) childrenByParentId.set(parentId, [...(childrenByParentId.get(parentId) ?? []), visible]);
  }

  for (const children of childrenByParentId.values()) {
    children.sort((first, second) => compareByOrder(first.node, second.node));
  }

  return childrenByParentId;
}

/** Page, nearest ancestors and the block itself, e.g. "Work › Project › Question". */
function fullPathOf({ node, chain }: VisibleRagNode, hiddenReferences: Map<number, Ref>): string {
  const pageNode = chain.at(-1);
  const page = pageNode ? safeTitle(pageNode, hiddenReferences) : '';
  const breadcrumb = chain
    .slice(0, -1)
    .reverse()
    .map((item) => safeTitle(item, hiddenReferences))
    .filter(Boolean)
    .slice(-MAX_BREADCRUMB_PARTS);
  return [page, ...breadcrumb, safeTitle(node, hiddenReferences)]
    .filter(Boolean)
    .map((part) => clip(part.replace(WHITESPACE_RUN, ' ').trim(), MAX_PATH_PART_CHARS))
    .join(PATH_SEPARATOR);
}

function metadataOf(visible: VisibleRagNode, hiddenReferences: Map<number, Ref>): string {
  const { node } = visible;
  const fullPath = fullPathOf(visible, hiddenReferences);
  const tags = tagSuffix(node, hiddenReferences).trim();
  return [
    fullPath ? `Path: ${fullPath}` : '',
    tags ? `Tags: ${tags}` : '',
    node.status ? `Status: ${node.status}` : '',
    ...visibleProperties(node, hiddenReferences).map((value) => `Property: ${value}`),
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * A RAG source is also a direct, privacy-filtered graph handle. Keeping it in the live
 * rendering (not in the persisted embedding text) lets a model open the matched block
 * rather than rereading an entire page when it needs deeper children or linked context.
 */
function sourceHeading(
  { source, isPicture }: RagChunk,
  { sourceNumber, continued }: { sourceNumber: number; continued: boolean },
): string {
  const marks = [isPicture && PICTURE_MARK, continued && '(continued)'].filter(Boolean);
  return [`[${sourceNumber}]`, source.label, ...marks, `[id:${source.uuid}]`].join(' ');
}

/** Renders the privacy-safe view for one locality, before anything reaches an embedder or model. */
export class RagChunker {
  #dependencies: ReadToolDeps;
  #hash: (text: string) => string;
  #locality: Locality;
  #access: Pick<RagChunkerOptions, 'withheldPages' | 'limit' | 'chats'>;

  constructor(dependencies: ReadToolDeps, options: RagChunkerOptions) {
    if (!options || typeof options.hash !== 'function') throw new Error('RAG chunking requires a hash function.');

    this.#dependencies = dependencies;
    this.#hash = options.hash;
    this.#locality = options.locality ?? 'cloud';
    this.#access = { withheldPages: options.withheldPages ?? [], limit: options.limit, chats: options.chats };
  }

  async chunks(nodes: readonly GNode[], onlySourceUuids?: ReadonlySet<string>): Promise<RagChunk[]> {
    const visibleNodes = this.#visibleNodes(nodes);
    if (visibleNodes.length === 0) return [];

    // Privacy of a referenced item depends on the referenced item, not on the source block.
    // Resolve the union once per page instead of issuing a full Logseq query for every block.
    // Besides being equivalent to per-block checks, this keeps a large background index from
    // flooding Logseq's DB worker with thousands of tiny reads.
    const hiddenReferences = await hiddenRefTargets(
      this.#dependencies,
      this.collector(),
      visibleNodes.map(({ node }) => node),
    );
    const childrenByParentId = groupByParent(visibleNodes);
    return visibleNodes
      .filter(({ uuid }) => !onlySourceUuids || onlySourceUuids.has(uuid.toLowerCase()))
      .flatMap((visible) => {
        const children = childrenByParentId.get(visible.node.id) ?? [];
        return this.#chunksOfNode(visible, children, hiddenReferences);
      });
  }

  /** Exact ranking must compare the same titles the recipient can read. */
  async visibleTitles(nodes: readonly GNode[]) {
    const visible = this.#visibleNodes(nodes);
    const linked = visible.filter(({ node }) => node.refs.length > 0 || node.tags.length > 0).map(({ node }) => node);
    const hidden = await hiddenRefTargets(this.#dependencies, this.collector(), linked);
    return visible.map(({ node, uuid }) => ({ uuid: uuid.toLowerCase(), title: titleOf(node, hidden) }));
  }

  inScope(node: GNode, scope?: SearchScope): boolean {
    return inSearchScope(node, scope, (page) => this.collector().isVisible(page, []));
  }

  /** What this reader may see, for text that is shown next to the chunks. */
  collector(): GraphReadCollector {
    return new GraphReadCollector(this.#dependencies.policy, this.#locality, this.#access);
  }

  #visibleNodes(nodes: readonly GNode[]): VisibleRagNode[] {
    const collector = this.collector();
    return nodes.flatMap((node) => {
      const { uuid, pageId } = node;
      if (!uuid || pageId === null || node.createdFromProperty !== null) return [];

      const chain = chainOf(node);
      if (isInsideAgentInstruction([node, ...chain])) return [];

      return collector.canOpen(node, chain) ? [{ node, chain: collector.pathInLimit(chain), uuid, pageId }] : [];
    });
  }

  #chunksOfNode(visible: VisibleRagNode, children: VisibleRagNode[], hiddenReferences: Map<number, Ref>): RagChunk[] {
    const { node, chain, uuid, pageId } = visible;
    const itemId = [node, ...chain].filter((entry) => !isPage(entry)).at(-1)?.id ?? node.id;
    const source = sourceLabel(visible, hiddenReferences);
    const body = normalizedLines(titleOf(node, hiddenReferences));
    if (body === '') return [];

    const prefix = clip(metadataOf(visible, hiddenReferences), MAX_METADATA_CHARS);
    const bodyBudget = Math.max(
      MIN_BODY_CHARS,
      TARGET_CHUNK_CHARS - prefix.length - (prefix ? PREFIX_SEPARATOR_CHARS : 0),
    );
    return splitBody(body, bodyBudget).map((segment, ordinal) => {
      const plainText = `${prefix ? `${prefix}\n\n` : ''}Block: ${normalizedText(segment)}`;
      // A semantic hit may land in any segment of a long question. Repeating its compact
      // direct-child answer context means that hit still carries what the heading explains.
      const { text, childUuids } = withChildSummary(plainText, children, hiddenReferences);
      return {
        sourceUuid: uuid.toLowerCase(),
        pageId,
        itemId,
        ordinal,
        ownText: segment,
        sourceHash: this.#hash(`rag-v${RAG_CHUNK_FORMAT_VERSION}\n${uuid}\n${ordinal}\n${text}`),
        text,
        updatedAt: node.updatedAt ?? node.createdAt ?? 0,
        source,
        contextUuids: [uuid.toLowerCase(), ...childUuids],
        isPicture: pictureFile(node) !== undefined,
      };
    });
  }

  /**
   * One group of fragments per requested source, in request order, each group
   * starting with its preferred (matched) fragment. Re-rendered from the live
   * graph, so a block that became hidden or was deleted simply has no group.
   */
  async sourceGroups(
    nodes: readonly GNode[],
    preferredOrdinals: ReadonlyMap<string, number> = new Map(),
  ): Promise<RagChunk[][]> {
    const requestedSources = preferredOrdinals.size > 0 ? new Set(preferredOrdinals.keys()) : undefined;
    const chunks = await this.chunks(nodes, requestedSources);
    const chunksBySource = new Map<string, RagChunk[]>();

    for (const chunk of chunks) {
      const sourceChunks = chunksBySource.get(chunk.sourceUuid);
      if (sourceChunks) sourceChunks.push(chunk);
      else chunksBySource.set(chunk.sourceUuid, [chunk]);
    }

    const groups =
      preferredOrdinals.size > 0
        ? [...preferredOrdinals.keys()]
            .map((uuid) => chunksBySource.get(uuid) ?? [])
            .filter((group) => group.length > 0)
        : [...chunksBySource.values()];
    return groups.map((group) => {
      group.sort((first, second) => first.ordinal - second.ordinal);
      return fragmentsNearestTo(group, preferredOrdinals.get(group[0]?.sourceUuid ?? ''));
    });
  }

  /** Re-renders a source at retrieval time, so index staleness can never bypass privacy. */
  async render(
    nodes: readonly GNode[],
    maximumCharacters: number,
    preferredOrdinals: ReadonlyMap<string, number> = new Map(),
  ): Promise<{ text: string; sources: RagSource[]; sentUuids: string[]; sentUuidsBySource: string[][] }> {
    const orderedGroups = await this.sourceGroups(nodes, preferredOrdinals);
    const sources: RagSource[] = [];
    const sentUuidsBySource: string[][] = [];
    let text = '';

    const add = (chunk: RagChunk, sourceNumber: number, continued: boolean): boolean => {
      const sourceText = `${sourceHeading(chunk, { sourceNumber, continued })}\n${chunk.text}`;
      if (text.length > 0 && text.length + sourceText.length + 2 > maximumCharacters) return false;

      text += `${text ? '\n\n' : ''}${sourceText}`;
      return true;
    };

    const addSentUuids = (sourceIndex: number, chunk: RagChunk): void => {
      const sent = sentUuidsBySource[sourceIndex] ?? [];
      for (const uuid of chunk.contextUuids) if (!sent.includes(uuid)) sent.push(uuid);
      sentUuidsBySource[sourceIndex] = sent;
    };

    const result = (): { text: string; sources: RagSource[]; sentUuids: string[]; sentUuidsBySource: string[][] } => ({
      text,
      sources,
      sentUuids: [...new Set(sentUuidsBySource.flat())],
      sentUuidsBySource,
    });

    // Give each selected source its matching fragment before a very long note can consume the
    // budget. Further, nearby fragments are interleaved and retain their source number so a
    // narrower external-tool result can still remove whole sources safely.
    const includedGroups: RagChunk[][] = [];

    for (const group of orderedGroups) {
      const first = group[0];
      if (!first || !add(first, sources.length + 1, false)) break;

      sources.push(first.source);
      addSentUuids(sources.length - 1, first);
      includedGroups.push(group);
    }

    for (let ordinal = 1; ordinal < Math.max(...includedGroups.map((group) => group.length), 0); ordinal += 1) {
      for (let index = 0; index < sources.length; index += 1) {
        const chunk = includedGroups[index]?.[ordinal];
        if (!chunk) continue;
        if (!add(chunk, index + 1, true)) return result();

        addSentUuids(index, chunk);
      }
    }

    return result();
  }
}

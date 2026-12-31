import { UUID_PATTERN } from '../shared/guards.ts';
import { isChatPage, isInChats } from '../rag/past-chat-notes.ts';
import { plainOutput } from './plain-output.ts';
import type { ProjectMembers } from '../projects/project-members.ts';
import type { Locality } from '../policy/privacy-policy.ts';
import { chainOf, formatDateTime, isPage } from '../graph/graph-entities.ts';
import type { GNode, PropEntry, PropValue, Ref } from '../graph/graph-entities.ts';
import { ACCESS_PROPERTY, isUnlisted, visibleTo } from '../policy/privacy-policy.ts';
import type { Policy } from '../policy/privacy-policy.ts';
import { HIDDEN_MARK, redactRefs } from '../policy/privacy-redaction.ts';
import { escapeRegularExpression } from '../shared/string-utils.ts';
import { truncate } from '../shared/text-format.ts';

import { formatTag } from './graph-write-text.ts';
import type { ToolOutput } from '../contracts/tool.ts';
import type { GraphBlockTree, PropertyView, ReadToolDeps } from './graph-read-contracts.ts';
import { LINE_BREAK, WHITESPACE_RUN } from '../shared/text-patterns.ts';
import { pictureFile } from '../graph/picture-block.ts';
import { compareByOrder } from '../graph/block-order.ts';

const BLOCK_UUID_LINK = new RegExp(String.raw`(?:\(\((${UUID_PATTERN})\)\)|\[\[(${UUID_PATTERN})\]\])`, 'gi');

const MAX_REFERENCE_TITLE_CHARS = 300;
const MAX_PROPERTY_VALUE_CHARS = 300;
const MAX_PROPERTY_SUMMARY_CHARS = 200;

const MAX_BLOCK_CHARS = 2000;
const MAX_OUTPUT_CHARS = 30_000;

/** The last line of a result that was too long. It has to say how to get the rest, or a model takes the part for all. */
export const OUTPUT_TRUNCATED_NOTE =
  '[output truncated: ask for less with a smaller limit or depth, then open single parts with get_block]';
/** Tells a model that a block is a picture. The system prompt says how to show one. */
export const PICTURE_MARK = '(picture)';
/** Stands for a link inside a link's label, whose own target was not looked up. */
const UNRESOLVED_LINK_LABEL = '[link]';

export function clipText(text: string, maximumLength: number): string {
  return truncate(text, maximumLength);
}

/** `withheldPages`: titles this requester never gets, with everything on them. */
export type CollectorOptions = {
  budget?: number;
  withheldPages?: readonly string[];
  /** Nothing outside these is opened. A link to such a note keeps its title. */
  limit?: ProjectMembers | undefined;
  /** Saved chats, by the block each starts with, that are shown although the two above leave them out. */
  chats?: ReadonlySet<string> | undefined;
};

/** Accumulates visible content and counts what privacy filtering hid. */
export class GraphReadCollector {
  readonly locality: Locality;
  readonly policy: Policy;
  sent = new Set<string>();
  hidden = 0;

  readonly budget?: number;
  readonly #withheldPages: ReadonlySet<string>;
  readonly #limit: ProjectMembers | undefined;
  readonly #chats: ReadonlySet<string> | undefined;

  constructor(policy: Policy, locality: Locality, { budget, withheldPages = [], limit, chats }: CollectorOptions = {}) {
    this.#limit = limit;
    this.#chats = chats;
    this.budget = budget;
    this.policy = policy;
    this.locality = locality;
    this.#withheldPages = new Set(withheldPages.map((title) => title.toLowerCase()));
  }

  /** An empty collector for the same requester, for a part of the result that may be left out again. */
  part(): GraphReadCollector {
    return new GraphReadCollector(this.policy, this.locality, {
      ...(this.budget === undefined ? {} : { budget: this.budget }),
      withheldPages: [...this.#withheldPages],
      limit: this.#limit,
      chats: this.#chats,
    });
  }

  /** Counts what a part showed and hid, once it is in the result. */
  include(part: GraphReadCollector): void {
    for (const uuid of part.sent) this.sent.add(uuid);
    this.hidden += part.hidden;
  }

  get maxCharacters(): number {
    return this.budget ?? MAX_OUTPUT_CHARS;
  }

  /** Their page counts too, for its title above them. Nothing else on it does. */
  #isInOwnChats(node: GNode): boolean {
    if (!this.#chats || this.#chats.size === 0) return false;

    return isChatPage(node) || isInChats(node, this.#chats);
  }

  #isWithheld(node: GNode): boolean {
    if (this.#withheldPages.size === 0 || this.#isInOwnChats(node)) return false;

    return [node, ...chainOf(node)].some(
      (entry) => isPage(entry) && this.#withheldPages.has(entry.title.toLowerCase()),
    );
  }

  isVisible(node: GNode, chain: GNode[]): boolean {
    if (this.#isWithheld(node)) return false;

    return visibleTo(this.policy.evaluate({ node, chain }).visibility, this.locality);
  }

  /** Visible, and inside the project that this connection is limited to. */
  canOpen(node: GNode, chain: GNode[]): boolean {
    return this.isInLimit(node) && this.isVisible(node, chain);
  }

  isInLimit(node: GNode): boolean {
    return this.#isInOwnChats(node) || (this.#limit?.has(node) ?? true);
  }

  /** What a limited connection may see of the notes above one: the page's title and what is in its project. */
  pathInLimit(chain: readonly GNode[]): GNode[] {
    return chain.filter((note) => isPage(note) || this.isInLimit(note));
  }

  /** A property on a visible note keeps its name unless a rule names the property itself. */
  hidesProperty(definition: GNode): boolean {
    const verdict = this.policy.evaluate({ node: definition, chain: [] });
    return !visibleTo(verdict.visibility, this.locality) && !isUnlisted(verdict);
  }

  markHidden(count = 1): void {
    this.hidden += count;
  }

  markSent(node: GNode): void {
    if (node.uuid) this.sent.add(node.uuid);
  }

  output(text: string): ToolOutput {
    const limit = this.maxCharacters;
    const truncatedText = text.length > limit ? `${text.slice(0, limit)}\n${OUTPUT_TRUNCATED_NOTE}` : text;
    return {
      text: truncatedText,
      sentUuids: [...this.sent],
      hiddenCount: this.hidden,
    };
  }
}

/** The definitions of the user's own properties on these nodes. Built-in ones are Logseq's, not notes. */
function definitionsOf(nodes: readonly GNode[]): Map<number, Ref> {
  const definitions = nodes.flatMap((node) => node.properties).filter(({ info }) => !info.builtIn);
  return new Map(definitions.map(({ info: { id, title } }) => [id, { id, title, uuid: null, isPage: true }]));
}

/** Everything a set of nodes points at: refs win over tags, and the first mention of a target wins after that. */
function referencesOf(nodes: readonly GNode[]): Map<number, Ref> {
  const referencesById = new Map<number, Ref>();

  const addMissing = (reference: Ref): void => {
    if (!referencesById.has(reference.id)) referencesById.set(reference.id, reference);
  };

  for (const node of nodes) {
    for (const reference of node.refs) referencesById.set(reference.id, reference);
    for (const tag of node.tags) addMissing({ id: tag.id, title: tag.title, uuid: null, isPage: true });

    for (const { target, refs } of node.properties.flatMap((property) => property.values)) {
      if (target) addMissing(target);

      refs.forEach(addMissing);
    }
  }

  return referencesById;
}

/** One read request: what it reads from, and what it has shown or hidden so far. */
export type GraphReadSession = { dependencies: ReadToolDeps; collector: GraphReadCollector };
export type RenderOptions = { view: PropertyView; includeIds?: boolean };

function refTo(node: GNode): Ref {
  return { id: node.id, title: node.title, uuid: node.uuid, isPage: isPage(node) };
}

/** Pages and blocks above these nodes that the requester may not see: a list can name a block and not its page. */
function hiddenAncestors(collector: GraphReadCollector, nodes: readonly GNode[]): Map<number, Ref> {
  const ancestors = new Map(nodes.flatMap(chainOf).map((ancestor) => [ancestor.id, ancestor]));
  const hidden = [...ancestors.values()].filter((ancestor) => !collector.isVisible(ancestor, chainOf(ancestor)));
  return new Map(hidden.map((ancestor) => [ancestor.id, refTo(ancestor)]));
}

async function loadedNotes(reader: ReadToolDeps['reader'], ids: Iterable<number>): Promise<GNode[]> {
  const wanted = [...ids];
  return wanted.length > 0 ? reader.byIds(wanted) : [];
}

/** The references without a loaded note that may be seen. A note we couldn't load counts as hidden (fail closed). */
function hiddenAmong(references: ReadonlyMap<number, Ref>, visible: readonly GNode[]): Map<number, Ref> {
  const visibleIds = new Set(visible.map((target) => target.id));
  return new Map([...references].filter(([id]) => !visibleIds.has(id)));
}

/**
 * What the requester may not see (by id) among everything these nodes show: the targets of their
 * refs, tags and property links, the definitions of their properties, and the notes above them. The
 * label of a visible target is that note's own text, so the links in it are looked up too. Each lookup
 * makes the Orchestrator start a program, so ask once for everything that one result shows.
 */
export async function hiddenRefTargets(
  dependencies: ReadToolDeps,
  collector: GraphReadCollector,
  nodes: readonly GNode[],
): Promise<Map<number, Ref>> {
  const { reader } = dependencies;
  const canSee = (target: GNode): boolean => collector.isVisible(target, chainOf(target));
  // Hits may show a page title or parent breadcrumb whose links are absent from the block itself.
  const path = new Map(nodes.flatMap((node) => [node, ...chainOf(node)]).map((node) => [node.id, node]));
  const references = referencesOf([...path.values()]);
  const definitions = definitionsOf(nodes);
  const loaded = await loadedNotes(reader, new Set([...references.keys(), ...definitions.keys()]));
  const targets = loaded.filter((node) => references.has(node.id) && canSee(node));
  const nested = new Map([...referencesOf(targets)].filter(([id]) => !references.has(id)));
  const nestedTargets = (await loadedNotes(reader, nested.keys())).filter(canSee);
  const shownDefinitions = loaded.filter((node) => definitions.has(node.id) && !collector.hidesProperty(node));
  return new Map([
    ...hiddenAmong(definitions, shownDefinitions),
    ...hiddenAncestors(collector, nodes),
    ...hiddenAmong(nested, nestedTargets),
    ...hiddenAmong(references, targets),
  ]);
}

/** User tags that text doesn't already show, so models can see and change them. */
export function tagSuffix(node: GNode, hiddenReferences: Map<number, Ref> = new Map()): string {
  const tags: string[] = [];

  for (const tag of node.tags) {
    if (!tag.title || tag.ident?.startsWith('logseq.class/') || hiddenReferences.has(tag.id)) continue;
    if (new RegExp(`#(\\[\\[)?${escapeRegularExpression(tag.title)}(?![\\w/-])`, 'i').test(node.title)) continue;

    const label = redactRefs(tag.title, [...hiddenReferences.values()]).text;
    tags.push(formatTag(label));
  }

  return tags.length ? ` ${tags.join(' ')}` : '';
}

/** A page's or parent's title as this requester may see it. */
export function titleOf(node: GNode, hiddenReferences: Map<number, Ref>): string {
  if (hiddenReferences.has(node.id)) return HIDDEN_MARK;

  // Logseq can report an inline tag only in block/tags. Its label can also contain links.
  const text =
    node.tags.length && node.title.includes('#')
      ? redactRefs(node.title, [...hiddenReferences.values()]).text
      : node.title;
  return renderReferenceText(text, node.refs, hiddenReferences);
}

export function textOf(node: GNode, hiddenReferences: Map<number, Ref>, fullText = false): string {
  const text = titleOf(node, hiddenReferences);
  const line = text.replace(LINE_BREAK, ' ');
  return (fullText ? line : clipText(line, MAX_BLOCK_CHARS)) + tagSuffix(node, hiddenReferences);
}

/** Properties the model can see: not the privacy setting, task status or one a rule hides by name. */
export function shownProperties(node: GNode, hiddenReferences: ReadonlyMap<number, Ref>): PropEntry[] {
  return node.properties.filter(
    ({ info }) =>
      info.title.toLowerCase() !== ACCESS_PROPERTY &&
      info.ident !== 'logseq.property/status' &&
      !hiddenReferences.has(info.id),
  );
}

/** A readable page/block link; blocks retain an exact tool handle for `get_block`. */
function blockReferenceText(reference: Ref, hiddenReferences: ReadonlyMap<number, Ref>): string | null {
  if (!reference.uuid) return null;

  // The label is the target's own text, so links in it follow the same rules.
  const { text } = redactRefs(reference.title, [...hiddenReferences.values()]);
  const title = clipText(
    text.replace(BLOCK_UUID_LINK, UNRESOLVED_LINK_LABEL).replace(LINE_BREAK, ' ').replace(WHITESPACE_RUN, ' ').trim(),
    MAX_REFERENCE_TITLE_CHARS,
  );
  if (title === '') return null;

  // Keep the display unambiguous even if a user put wiki-link delimiters in the target text.
  const linkTitle = title.replaceAll('[[', '［［').replaceAll(']]', '］］');
  return reference.isPage ? `[[${linkTitle}]]` : `[[${linkTitle}]] (id:${reference.uuid})`;
}

/**
 * Redacts hidden targets and replaces raw UUID links with their page/block titles. A raw
 * `((uuid))` or `[[uuid]]` is difficult for a model to reason about; block labels retain a
 * small id suffix for a later get_block or exact edit.
 */
export function renderReferenceText(
  text: string,
  references: readonly Ref[],
  hiddenReferences: Map<number, Ref>,
): string {
  const hidden = references.filter((reference) => hiddenReferences.has(reference.id));
  const redacted = redactRefs(text, hidden).text;
  const labels = new Map<string, string>();

  for (const reference of references) {
    if (hiddenReferences.has(reference.id) || !reference.uuid) continue;

    const label = blockReferenceText(reference, hiddenReferences);
    if (label) labels.set(reference.uuid.toLowerCase(), label);
  }

  if (labels.size === 0) return redacted;

  return redacted.replace(
    BLOCK_UUID_LINK,
    (matchedLink, parenUuid: string | undefined, wikiUuid: string | undefined) =>
      labels.get((parenUuid ?? wikiUuid ?? '').toLowerCase()) ?? matchedLink,
  );
}

/** One value as the model sees it: [[Page]], a labeled block link, or text with hidden links redacted. */
export function valueText(propertyValue: PropValue, hiddenReferences: Map<number, Ref>): string {
  if (propertyValue.target) {
    if (hiddenReferences.has(propertyValue.target.id)) return HIDDEN_MARK;

    const rendered = blockReferenceText(propertyValue.target, hiddenReferences);
    if (!propertyValue.target.isPage) return rendered ?? propertyValue.text;

    const rawUuidLink =
      propertyValue.target.uuid !== null &&
      new RegExp(`^\\[\\[${escapeRegularExpression(propertyValue.target.uuid)}\\]\\]$`, 'i').test(propertyValue.text);
    return (propertyValue.text === propertyValue.target.title || rawUuidLink) && rendered
      ? rendered
      : propertyValue.text;
  }

  return renderReferenceText(propertyValue.text, propertyValue.refs, hiddenReferences).replace(LINE_BREAK, ' ');
}

export function propertyLines(node: GNode, indent: string, hiddenReferences: Map<number, Ref>): string[] {
  return shownProperties(node, hiddenReferences).map(
    (property) =>
      `${indent}  ${property.info.title}:: ${clipText(property.values.map((propertyValue) => valueText(propertyValue, hiddenReferences)).join(', '), MAX_PROPERTY_VALUE_CHARS)}`,
  );
}

export function propertyNote(node: GNode, view: PropertyView, hiddenReferences: Map<number, Ref>): string {
  if (view !== 'names') return '';

  const names = shownProperties(node, hiddenReferences).map((property) => property.info.title);
  return names.length ? `  (props: ${clipText(names.join(', '), MAX_PROPERTY_SUMMARY_CHARS)})` : '';
}

/** The text of a picture's block is often only a file name, so a model could not tell that it is one. */
export function pictureNote(node: GNode): string {
  return pictureFile(node) === undefined ? '' : `  ${PICTURE_MARK}`;
}

export function statusNote(node: GNode): string {
  return `${pictureNote(node)}${node.status ? `  (status: ${node.status})` : ''}`;
}

export function timestampLines(node: GNode, indent: string): string[] {
  const timestamps: string[] = [];
  if (node.createdAt !== null) timestamps.push(`created ${formatDateTime(node.createdAt)}`);

  if (node.updatedAt !== null && node.updatedAt !== node.createdAt) {
    timestamps.push(`updated ${formatDateTime(node.updatedAt)}`);
  }

  return timestamps.length ? [`${indent}  (${timestamps.join(', ')})`] : [];
}

export function nodeIdTag(node: GNode, includeIds = true): string {
  return includeIds && node.uuid ? `  [id:${node.uuid}]` : '';
}

export function buildTree(page: GNode, blocks: GNode[]): GraphBlockTree {
  const children = new Map<number, GNode[]>();

  for (const block of blocks) {
    if (block.createdFromProperty !== null || block.parentId === null) continue;

    const childBlocks = children.get(block.parentId) ?? [];
    childBlocks.push(block);
    children.set(block.parentId, childBlocks);
  }

  for (const childBlocks of children.values()) {
    childBlocks.sort(compareByOrder);
  }

  return { page, children };
}

function subtreeSize(tree: GraphBlockTree, id: number): number {
  let descendantCount = 0;
  for (const child of tree.children.get(id) ?? []) descendantCount += 1 + subtreeSize(tree, child.id);
  return descendantCount;
}

export type OutlineRoot = {
  /** The walk starts at this node's children. */
  id: number;
  /** The root itself and its parents, nearest first. */
  chain: GNode[];
  maxDepth: number;
};
export type OutlineItem = { node: GNode; depth: number };

/** Walks a tree under the root, keeping only visible blocks. */
export function visibleOutline(tree: GraphBlockTree, root: OutlineRoot, collector: GraphReadCollector): OutlineItem[] {
  const visibleItems: OutlineItem[] = [];

  const walk = (parentId: number, chain: GNode[], depth: number): void => {
    for (const child of tree.children.get(parentId) ?? []) {
      if (!collector.isVisible(child, chain)) {
        collector.markHidden(1 + subtreeSize(tree, child.id));
        continue;
      }

      visibleItems.push({ node: child, depth });
      collector.markSent(child);
      if (depth + 1 < root.maxDepth) walk(child.id, [child, ...chain], depth + 1);
    }
  };

  walk(root.id, root.chain, 0);
  return visibleItems;
}

type OutlineOptions = RenderOptions & { indent?: string; fullText?: boolean };

export function outlineLines(
  items: readonly OutlineItem[],
  hiddenRefs: Map<number, Ref>,
  { view, includeIds = true, indent: baseIndent = '', fullText = false }: OutlineOptions,
): string[] {
  return items.flatMap(({ node, depth }) => {
    const indent = baseIndent + '  '.repeat(depth);
    return [
      `${indent}- ${textOf(node, hiddenRefs, fullText)}${statusNote(node)}${propertyNote(node, view, hiddenRefs)}${nodeIdTag(node, includeIds)}`,
      ...(view === 'values' ? propertyLines(node, indent, hiddenRefs) : []),
    ];
  });
}

export function notFoundPage(title: string): ToolOutput {
  return plainOutput(`No page named "${title}". search_pages finds the exact title by a part of it.`);
}

import { chainOf, isPage } from '../graph/graph-entities.ts';
import type { GNode, Ref } from '../graph/graph-entities.ts';
import { LINE_BREAK, WHITESPACE_RUN } from '../shared/text-patterns.ts';
import {
  clipText,
  hiddenRefTargets,
  nodeIdTag,
  propertyLines,
  propertyNote,
  shownProperties,
  statusNote,
  tagSuffix,
  textOf,
  titleOf,
  timestampLines,
} from './graph-read-rendering.ts';
import type { GraphReadCollector, GraphReadSession, RenderOptions } from './graph-read-rendering.ts';
import { excerptAround } from './word-excerpt.ts';
import type { WordQuery } from './word-search.ts';

/** Result lines for search, list and discovery tools. Outlines live in `graph-read-rendering.ts`. */

const MAX_BREADCRUMB_PART_CHARS = 160;
const MAX_DISCOVERY_PROPERTIES_CHARS = 200;
const MAX_SEARCH_CHILD_CONTEXT_CHARS = 2_000;
const MAX_SEARCH_CHILD_CHARS = 800;
/** Up to here a found block is shown whole, because the fact that was asked for can stand at its end. */
const MAX_WHOLE_BLOCK_CHARS = MAX_SEARCH_CHILD_CHARS;
/** Of a longer one, only the part around the found words is shown. Its start would say little and cost more. */
const EXCERPT_CHARS = 400;
const PATH_SEPARATOR = ' › ';
const MORE_CHILDREN_LINE = '  ↳ (more direct children; use get_block with this result id to read them)';

/** `path`: the page and the lines above a block, from the top. */
export type GraphHit = { node: GNode; page: GNode | undefined; path: readonly GNode[] };
/** `withPath`: say where a block stands by all of its path, not only by its page. */
type HitLineOptions = RenderOptions & { withPath?: boolean };
export type HitOptions = HitLineOptions & { limit: number };

/** Keeps visible nodes up to limit, counting all hidden nodes and marking sent ones. */
export function visibleGraphItems(
  collector: GraphReadCollector,
  nodes: readonly GNode[],
  options: { limit: number; markAsSent?: boolean },
): GraphHit[] {
  const { limit, markAsSent = true } = options;
  const visibleNodes: GraphHit[] = [];

  for (const node of nodes) {
    if (node.createdFromProperty !== null) continue;

    const chain = chainOf(node);

    if (!collector.canOpen(node, chain)) {
      collector.markHidden();
      continue;
    }

    if (visibleNodes.length >= limit) break;

    visibleNodes.push({
      node,
      page: isPage(node) ? undefined : chain.at(-1),
      path: collector.pathInLimit(chain).reverse(),
    });
    if (markAsSent) collector.markSent(node);
  }

  return visibleNodes;
}

function pageNote(page: GNode | undefined, hiddenRefs: Map<number, Ref>): string {
  return `  (page "${page ? titleOf(page, hiddenRefs) : '?'}")`;
}

/** "Page › Parent › text", with hidden links redacted in every part. */
function textWithPath(path: readonly GNode[], text: string, hiddenRefs: Map<number, Ref>): string {
  const above = path.map((node) =>
    clipText(titleOf(node, hiddenRefs).replace(WHITESPACE_RUN, ' ').trim(), MAX_BREADCRUMB_PART_CHARS),
  );
  return [...above, text].filter(Boolean).join(PATH_SEPARATOR);
}

function hitText({ node, page, path }: GraphHit, hiddenRefs: Map<number, Ref>, withPath: boolean): string {
  if (isPage(node)) return `page "${titleOf(node, hiddenRefs)}"${tagSuffix(node, hiddenRefs)}`;

  const text = `${textOf(node, hiddenRefs)}${statusNote(node)}`;
  return withPath ? textWithPath(path, text, hiddenRefs) : `${text}${pageNote(page, hiddenRefs)}`;
}

export function renderGraphHitLines(
  items: readonly GraphHit[],
  hiddenRefs: Map<number, Ref>,
  { view, includeIds = true, withPath = false }: HitLineOptions,
): string[] {
  return items.flatMap((item) => {
    const { node } = item;
    return [
      `- ${hitText(item, hiddenRefs, withPath)}${propertyNote(node, view, hiddenRefs)}${nodeIdTag(node, includeIds)}`,
      ...(view === 'values' ? propertyLines(node, '', hiddenRefs) : []),
    ];
  });
}

/** One-line summary of a block with its page or its whole path, for search/list results. */
export async function renderHits(
  { dependencies, collector }: GraphReadSession,
  nodes: readonly GNode[],
  options: HitOptions,
): Promise<string[]> {
  const visibleNodes = visibleGraphItems(collector, nodes, options);
  const hiddenRefs = await hiddenRefTargets(
    dependencies,
    collector,
    visibleNodes.map((item) => item.node),
  );
  return renderGraphHitLines(visibleNodes, hiddenRefs, options);
}

function visibleChildren(collector: GraphReadCollector, children: readonly GNode[]): GNode[] {
  return children.filter((child) => {
    if (child.createdFromProperty !== null) return false;

    if (!collector.isVisible(child, chainOf(child))) {
      collector.markHidden();
      return false;
    }

    return true;
  });
}

function childLines(
  { collector, hiddenRefs }: { collector: GraphReadCollector; hiddenRefs: Map<number, Ref> },
  children: readonly GNode[],
  { view, includeIds = true }: RenderOptions,
): string[] {
  const lines: string[] = [];
  let childCharacters = 0;

  for (const child of children) {
    const childText = clipText(textOf(child, hiddenRefs), MAX_SEARCH_CHILD_CHARS);

    if (childCharacters > 0 && childCharacters + childText.length > MAX_SEARCH_CHILD_CONTEXT_CHARS) {
      return [...lines, MORE_CHILDREN_LINE];
    }

    collector.markSent(child);
    childCharacters += childText.length;
    lines.push(
      `  ↳ ${childText}${statusNote(child)}${propertyNote(child, view, hiddenRefs)}${nodeIdTag(child, includeIds)}`,
      ...(view === 'values' ? propertyLines(child, '  ', hiddenRefs) : []),
    );
  }

  return lines;
}

function foundText(node: GNode, query: WordQuery, hiddenRefs: Map<number, Ref>): string {
  const text = titleOf(node, hiddenRefs).replace(LINE_BREAK, ' ');
  const shown = text.length > MAX_WHOLE_BLOCK_CHARS ? excerptAround(text, query, EXCERPT_CHARS) : text;
  return `${shown}${tagSuffix(node, hiddenRefs)}`;
}

type FoundBlocks = {
  query: WordQuery;
  nodes: readonly GNode[];
  childrenByParentId: ReadonlyMap<number, readonly GNode[]>;
  showDates?: boolean;
};

/**
 * Search is usually the first stop, so make a question heading usable without a second full-page
 * read: show its breadcrumb and direct visible children (often the answer). The child text is
 * bounded only to protect a tool result; `get_block` remains available for a deeper outline.
 */
export async function renderSearchHitsWithChildren(
  { dependencies, collector }: GraphReadSession,
  matches: FoundBlocks,
  options: HitOptions,
): Promise<string[]> {
  const { view, includeIds = true } = options;
  const hitsWithChildren = visibleGraphItems(collector, matches.nodes, options).map(({ node, path }) => ({
    ...{ node, path },
    children: visibleChildren(collector, matches.childrenByParentId.get(node.id) ?? []),
  }));
  const hiddenRefs = await hiddenRefTargets(dependencies, collector, [
    ...hitsWithChildren.flatMap(({ node }) => [node, ...chainOf(node)]),
    ...hitsWithChildren.flatMap(({ children }) => children),
  ]);
  return hitsWithChildren.flatMap(({ node, path, children }) => {
    const text = textWithPath(path, foundText(node, matches.query, hiddenRefs), hiddenRefs);
    return [
      `- ${text}${statusNote(node)}${propertyNote(node, view, hiddenRefs)}${nodeIdTag(node, includeIds)}`,
      ...(view === 'values' ? propertyLines(node, '', hiddenRefs) : []),
      ...(matches.showDates ? timestampLines(node, '') : []),
      ...childLines({ collector, hiddenRefs }, children, options),
    ];
  });
}

/** Tags and property schemas are entities too, but calling either one a page is confusing. */
export function discoveryKind(node: GNode): 'tag' | 'property' | 'page' | 'block' | 'node' {
  if (node.ident?.includes('.class/')) return 'tag';
  if (node.ident?.includes('.property/')) return 'property';
  if (isPage(node)) return 'page';
  if (node.pageId !== null) return 'block';

  return 'node';
}

function discoveryPropertyNote(node: GNode, hiddenRefs: Map<number, Ref>): string {
  const properties = shownProperties(node, hiddenRefs)
    .map((property) => property.info.title)
    .join(', ');
  return properties ? `  (props: ${clipText(properties, MAX_DISCOVERY_PROPERTIES_CHARS)})` : '';
}

function discoveryText({ node, page }: GraphHit, hiddenRefs: Map<number, Ref>): string {
  const properties = discoveryPropertyNote(node, hiddenRefs);

  switch (discoveryKind(node)) {
    case 'tag':
      return `tag #${titleOf(node, hiddenRefs)}${tagSuffix(node, hiddenRefs)}${properties}`;
    case 'property':
      return `property ${titleOf(node, hiddenRefs)}${properties}`;
    case 'page':
      return `page "${titleOf(node, hiddenRefs)}"${tagSuffix(node, hiddenRefs)}${properties}`;
    case 'block':
      return `block ${textOf(node, hiddenRefs)}${pageNote(page, hiddenRefs)}${properties}`;
    case 'node':
      return `node ${titleOf(node, hiddenRefs)}`;
  }
}

export async function renderDiscovery(
  { dependencies, collector }: GraphReadSession,
  nodes: readonly GNode[],
  { limit, includeIds = true }: { limit: number; includeIds?: boolean },
): Promise<string[]> {
  const visibleNodes = visibleGraphItems(collector, nodes, { limit });
  const hiddenRefs = await hiddenRefTargets(
    dependencies,
    collector,
    visibleNodes.map((item) => item.node),
  );
  return visibleNodes.map((item) => `- ${discoveryText(item, hiddenRefs)}${nodeIdTag(item.node, includeIds)}`);
}

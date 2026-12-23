import { compareText } from '../../../core/src/graph/block-order.ts';
import { PRACTICE_PROPERTIES, VALUE_SEPARATOR } from './practice-constants.ts';
import { dayOfTitle, pageUuid } from './practice-notes.ts';
import type { PracticeBlock, PracticeNotes, Properties } from './practice-notes.ts';

const LINK = /\[\[([^[\]]+)\]\]/gu;
const BLOCK_UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu;

/**
 * What every page and block of a graph holds at one moment. The links in a text stay as Logseq stores them, by
 * UUID, so a page that gets a new name changes no block.
 */
export type StateBlock = {
  uuid: string;
  /** The UUID of its page. */
  page: string;
  /** The UUID of the block above it; null right under the page. */
  parent: string | null;
  /** Its place among the blocks next to it, from 0. */
  position: number;
  text: string;
  tags: string[];
  /** Status, priority and deadline too. */
  properties: Properties;
};

export type StatePage = { uuid: string; title: string; tags: string[]; properties: Properties };

export type GraphState = { pages: ReadonlyMap<string, StatePage>; blocks: ReadonlyMap<string, StateBlock> };

/** `[[Page]]` as Logseq stores it. A link that already has a UUID stays. */
export function storedLinks(text: string): string {
  return text.replace(LINK, (link, target: string) => (BLOCK_UUID.test(target) ? link : `[[${pageUuid(target)}]]`));
}

/** Values of one property in a fixed order, because Logseq keeps none. */
export const joinValues = (values: readonly string[]): string => [...values].sort().join(VALUE_SEPARATOR);

function stateBlocks(
  blocks: readonly PracticeBlock[],
  { page, parent }: Pick<StateBlock, 'page' | 'parent'>,
): StateBlock[] {
  return blocks.flatMap(({ uuid, text, tags, properties, children }, position) => [
    { ...{ uuid, page, parent, position }, ...{ text: storedLinks(text), tags }, properties: sortedValues(properties) },
    ...stateBlocks(children, { page, parent: uuid }),
  ]);
}

/** The names in a fixed order too, so that two states can be compared as text. */
export const sortProperties = (properties: Properties): Properties =>
  Object.fromEntries(Object.entries(properties).sort(([first], [second]) => compareText(first, second)));

function sortedValues(properties: Properties): Properties {
  return sortProperties(
    Object.fromEntries(
      Object.entries(properties).map(([name, value]) => {
        const holdsSeveral = PRACTICE_PROPERTIES.get(name) === 'pages';
        return [name, holdsSeveral ? joinValues(value.split(VALUE_SEPARATOR)) : value];
      }),
    ),
  );
}

export function stateOfNotes({ pages }: PracticeNotes): GraphState {
  const blocks = pages.flatMap((page) => stateBlocks(page.blocks, { page: page.uuid, parent: null }));
  return {
    pages: new Map(
      pages.map(({ uuid, title, tags, properties }) => [
        uuid,
        { ...{ uuid, title, tags }, properties: sortedValues(properties) },
      ]),
    ),
    blocks: new Map(blocks.map((block) => [block.uuid, block])),
  };
}

/** The text with the names of the linked pages, and the first words of the linked blocks. */
export function shownText({ pages, blocks }: GraphState, text: string): string {
  return text.replace(LINK, (link, target: string) => {
    const title = pages.get(target)?.title;
    if (title !== undefined) return `[[${title}]]`;

    const linked = blocks.get(target)?.text;
    return linked === undefined ? link : `((${linked}))`;
  });
}

export function pageByTitle({ pages }: GraphState, title: string): StatePage | undefined {
  const wanted = title.toLowerCase();
  return [...pages.values()].find((page) => page.title.toLowerCase() === wanted);
}

/** The blocks right under a block or page, in their order. */
export function childrenOf(
  { blocks }: GraphState,
  { page, parent }: Pick<StateBlock, 'page' | 'parent'>,
): StateBlock[] {
  return [...blocks.values()]
    .filter((block) => block.page === page && block.parent === parent)
    .sort((first, second) => first.position - second.position);
}

/** The blocks above this one, the nearest first. */
export function ancestorsOf({ blocks }: GraphState, { parent }: Pick<StateBlock, 'parent'>): StateBlock[] {
  const above: StateBlock[] = [];

  for (let upper = parent; upper !== null;) {
    const block = blocks.get(upper);
    if (!block || above.includes(block)) break;

    above.push(block);
    upper = block.parent;
  }

  return above;
}

/** A block and everything under it, as they stand on the page. */
export function subtreeOf(state: GraphState, block: StateBlock): StateBlock[] {
  const children = childrenOf(state, { page: block.page, parent: block.uuid });
  return [block, ...children.flatMap((child) => subtreeOf(state, child))];
}

export const isDayPage = ({ title }: StatePage): boolean => dayOfTitle(title) !== null;

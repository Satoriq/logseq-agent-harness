import type { GraphState, StateBlock, StatePage } from '../practice/graph-state.ts';
import { PART } from './work-constants.ts';

/** What is different about one page or block. `null` stands for "was not there" and "is gone". */
export type Difference<Item> = { before: Item | null; after: Item | null };
export type StateChanges = { pages: Difference<StatePage>[]; blocks: Difference<StateBlock>[] };

/** The name of one difference, for matching what a task expects with what happened. */
export const partOf = (uuid: string, part: string): string => `${uuid} ${part}`;
/** "place" from "<uuid> place". */
export const partName = (part: string): string => part.slice(part.indexOf(' ') + 1);
export const addedPart = (uuid: string): string => partOf(uuid, PART.added);
export const gonePart = (uuid: string): string => partOf(uuid, PART.gone);
export const textPart = (uuid: string): string => partOf(uuid, PART.text);
export const placePart = (uuid: string): string => partOf(uuid, PART.place);
export const tagsPart = (uuid: string): string => partOf(uuid, PART.tags);
export const titlePart = (uuid: string): string => partOf(uuid, PART.title);

function compareItems<Item extends { uuid: string }>(
  before: ReadonlyMap<string, Item>,
  after: ReadonlyMap<string, Item>,
): Difference<Item>[] {
  const changed = [...before.values()].flatMap((item) => {
    const now = after.get(item.uuid) ?? null;
    return JSON.stringify(now) === JSON.stringify(item) ? [] : [{ before: item, after: now }];
  });
  const added = [...after.values()]
    .filter(({ uuid }) => !before.has(uuid))
    .map((item) => ({ before: null, after: item }));
  return [...changed, ...added];
}

export function compareStates(before: GraphState, after: GraphState): StateChanges {
  return { pages: compareItems(before.pages, after.pages), blocks: compareItems(before.blocks, after.blocks) };
}

function applyTo<Item extends { uuid: string }>(
  items: ReadonlyMap<string, Item>,
  differences: readonly Difference<Item>[],
): Map<string, Item> {
  const changed = new Map(items);

  for (const { before, after } of differences) {
    if (after) changed.set(after.uuid, after);
    else if (before) changed.delete(before.uuid);
  }

  return changed;
}

/**
 * Some models move a block by writing it again somewhere else and deleting the old one. For the user nothing is
 * lost then, so the new block counts as the old one.
 */
export function followCopies(before: GraphState, after: GraphState): GraphState {
  const isNew = ({ uuid }: StateBlock): boolean => !before.blocks.has(uuid);
  const copies = new Map<string, string>();

  for (const { uuid, text } of before.blocks.values()) {
    if (after.blocks.has(uuid) || text.trim() === '') continue;

    const copy = [...after.blocks.values()].find(
      (block) => isNew(block) && block.text === text && !copies.has(block.uuid),
    );
    if (copy) copies.set(copy.uuid, uuid);
  }

  if (copies.size === 0) return after;

  const nameOf = (uuid: string): string => copies.get(uuid) ?? uuid;
  const blocks = [...after.blocks.values()].map((block) => ({
    ...block,
    uuid: nameOf(block.uuid),
    parent: block.parent === null ? null : nameOf(block.parent),
  }));
  return { pages: after.pages, blocks: new Map(blocks.map((block) => [block.uuid, block])) };
}

/** The end of a chat again, from the start and what a run saved. */
export function applyChanges(before: GraphState, { pages, blocks }: StateChanges): GraphState {
  return { pages: applyTo(before.pages, pages), blocks: applyTo(before.blocks, blocks) };
}

function changedNames(before: StatePage | StateBlock, after: StatePage | StateBlock): string[] {
  const names = new Set([...Object.keys(before.properties), ...Object.keys(after.properties)]);
  const properties = [...names].filter((name) => before.properties[name] !== after.properties[name]);
  return before.tags.join() === after.tags.join() ? properties : [PART.tags, ...properties];
}

/** Every part of a block that is different. Only its number among the blocks next to it does not count. */
export function blockParts({ before, after }: Difference<StateBlock>): string[] {
  const uuid = (before ?? after)?.uuid ?? '';
  if (!before) return [addedPart(uuid)];
  if (!after) return [gonePart(uuid)];

  const isMoved = before.parent !== after.parent || before.page !== after.page;
  return [
    ...(before.text === after.text ? [] : [PART.text]),
    ...(isMoved ? [PART.place] : []),
    ...changedNames(before, after),
  ].map((part) => partOf(uuid, part));
}

export function pageParts({ before, after }: Difference<StatePage>): string[] {
  const uuid = (before ?? after)?.uuid ?? '';
  if (!before) return [addedPart(uuid)];
  if (!after) return [gonePart(uuid)];

  return [...(before.title === after.title ? [] : [PART.title]), ...changedNames(before, after)].map((part) =>
    partOf(uuid, part),
  );
}

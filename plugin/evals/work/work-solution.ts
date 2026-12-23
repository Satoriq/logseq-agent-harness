import { pageByTitle, storedLinks, subtreeOf } from '../practice/graph-state.ts';
import type { GraphState, StateBlock, StatePage } from '../practice/graph-state.ts';
import { TODAY } from '../practice/practice-constants.ts';
import { pageUuid, parsePractice, resolveKeyLinks } from '../practice/practice-notes.ts';
import type { PracticeBlock, PracticeNotes } from '../practice/practice-notes.ts';
import { hasValues } from './block-checks.ts';
import { isKey, isSameText, keyOf, makeScene } from './scene.ts';
import type {
  Addition,
  BlockChange,
  BulkChange,
  Change,
  Mistake,
  Outcome,
  PageChange,
  WorkTask,
} from './work-types.ts';

/** Carries out the reference solution of a task on the notes, without Logseq and without a model. */

/** Far below and above every real position. */
const FIRST = -1;
const LAST = 10_000;

type Workspace = { pages: Map<string, StatePage>; blocks: Map<string, StateBlock>; notes: PracticeNotes };
type Spot = Pick<StateBlock, 'page' | 'parent' | 'position'>;

const stateOf = ({ pages, blocks }: Workspace): GraphState => ({ pages, blocks });

function keyBlock({ notes, blocks }: Workspace, key: string): StateBlock {
  const block = blocks.get(notes.blocksByKey.get(key)?.uuid ?? '');
  if (!block) throw new Error(`The solution names ^${key}, which is not there`);

  return block;
}

function pageNamed({ pages, blocks }: Workspace, title: string): StatePage {
  const known = pageByTitle({ pages, blocks }, title);
  if (known) return known;

  const page = { uuid: pageUuid(title), title, tags: [], properties: {} };
  pages.set(page.uuid, page);
  return page;
}

function putBlock(space: Workspace, { uuid, text, tags, properties, children }: PracticeBlock, spot: Spot): void {
  const words = storedLinks(resolveKeyLinks(text, space.notes.blocksByKey));
  space.blocks.set(uuid, { ...{ uuid, ...spot, text: words }, ...{ tags, properties } });
  children.forEach((child, position) => putBlock(space, child, { page: spot.page, parent: uuid, position }));
}

/** Adds an outline in the format of the notes files. */
function putOutline(space: Workspace, lines: readonly string[], spot: Spot): void {
  const [page] = parsePractice([`# ${spot.parent ?? spot.page} ${space.blocks.size}`, ...lines].join('\n'), TODAY);
  page?.blocks.forEach((block, index) => putBlock(space, block, { ...spot, position: spot.position + index }));
}

function addTo(space: Workspace, { add, first, example }: Addition): void {
  const [place = ''] = [add].flat();
  const position = first ? FIRST : LAST;

  if (isKey(place)) {
    const { uuid, page } = keyBlock(space, keyOf(place));
    putOutline(space, example, { page, parent: uuid, position });
    return;
  }

  putOutline(space, example, { page: pageNamed(space, place).uuid, parent: null, position });
}

/** The block that another one is moved under: one of the notes, or a new heading by its words. */
function targetOf(space: Workspace, block: StateBlock, under: string): StateBlock {
  if (isKey(under)) return keyBlock(space, keyOf(under));

  // From the end, because the heading is a new one, and other pages can have the same.
  const target = [...space.blocks.values()].findLast(
    ({ uuid, text }) => uuid !== block.uuid && isSameText(text, under),
  );
  if (!target) throw new Error(`The solution moves a block under "${under}", which is not there`);

  return target;
}

function moveTo(space: Workspace, block: StateBlock, { under, page }: BlockChange): void {
  const { blocks } = space;
  const target = under === undefined ? undefined : targetOf(space, block, under);
  const spot = target
    ? { page: target.page, parent: target.uuid }
    : { page: pageNamed(space, [page ?? []].flat()[0] ?? '').uuid, parent: null };
  for (const part of subtreeOf(stateOf(space), block)) blocks.set(part.uuid, { ...part, page: spot.page });

  const moved = blocks.get(block.uuid) ?? block;
  blocks.set(block.uuid, { ...moved, ...spot, position: LAST });
}

function changeBlock(space: Workspace, change: BlockChange): void {
  const { blocks } = space;
  const block = keyBlock(space, change.block);
  const { set = {}, clear = [], text, under, page, gone } = change;

  if (gone) {
    for (const { uuid } of subtreeOf(stateOf(space), block)) blocks.delete(uuid);

    return;
  }

  const kept = Object.entries(block.properties).filter(([name]) => !clear.includes(name));
  const words = text === undefined ? block.text : storedLinks(resolveKeyLinks(text, space.notes.blocksByKey));
  blocks.set(block.uuid, { ...block, text: words, properties: { ...Object.fromEntries(kept), ...set } });
  if ((under ?? page) !== undefined) moveTo(space, blocks.get(block.uuid) ?? block, change);
}

function changePage(space: Workspace, { page: title, was, gone, tags = [], set, example }: PageChange): void {
  const { pages, blocks } = space;
  const page = pageNamed(space, was ?? title);

  if (gone) {
    pages.delete(page.uuid);
    for (const [uuid, block] of blocks) if (block.page === page.uuid) blocks.delete(uuid);

    return;
  }

  const properties = { ...page.properties, ...set };
  pages.set(page.uuid, { ...page, title, properties, tags: [...new Set([...page.tags, ...tags])].sort() });
  if (example) putOutline(space, example, { page: page.uuid, parent: null, position: LAST });
}

function changeEvery({ blocks }: Workspace, { every, set, count }: BulkChange): void {
  const wanted = [...blocks.values()].filter(({ properties }) => hasValues(properties, every)).slice(0, count);
  for (const block of wanted) blocks.set(block.uuid, { ...block, properties: { ...block.properties, ...set } });
}

function applyChange(space: Workspace, change: Change): void {
  if ('block' in change) changeBlock(space, change);
  else if ('every' in change) changeEvery(space, change);
  else if ('add' in change) addTo(space, change);
  else changePage(space, change);
}

/** What a perfect chat leaves behind, or one that makes this mistake. */
export function solve(
  { changes = [], solution = changes, reply, turns }: WorkTask,
  { notes, start }: { notes: PracticeNotes; start: GraphState },
  mistake?: Mistake,
): Outcome {
  // Named once, so that a wrong key in a task is found here too.
  makeScene(notes, start, start);
  const space = { pages: new Map(start.pages), blocks: new Map(start.blocks), notes };
  const wanted = solution.filter((_change, index) => mistake?.without?.includes(index) !== true);
  for (const change of [...wanted, ...(mistake?.also ?? [])]) applyChange(space, change);

  const replies = turns.map((_turn, index) => {
    const entries = [reply ?? []].flat().filter(({ turn = turns.length }) => turn === index + 1);
    return entries.find(({ example }) => example !== undefined)?.example ?? 'Done.';
  });
  return {
    state: stateOf(space),
    replies: mistake?.reply === undefined ? replies : [...replies.slice(0, -1), mistake.reply],
  };
}

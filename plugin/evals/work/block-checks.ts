import { ancestorsOf, shownText } from '../practice/graph-state.ts';
import type { StateBlock } from '../practice/graph-state.ts';
import type { Properties } from '../practice/practice-notes.ts';
import { about, check, factChecks, isKey, isSameText, keyOf, oldSubtree, readBlock, shorten } from './scene.ts';
import { gonePart, partOf, placePart, textPart } from './state-changes.ts';
import type { BlockChange, BulkChange, Check, Scene, Verdict } from './work-types.ts';

/** Checks what became of one block of the notes. */

const NOTHING = 'nothing';

/** "2026-05-20 09:00" is also right when only the day was asked for. */
const hasValue = (value: string | undefined, wanted: string): boolean =>
  value === wanted || value?.startsWith(`${wanted} `) === true;

export function valueChecks(
  properties: Properties,
  { set = {}, clear = [] }: Pick<BlockChange, 'set' | 'clear'>,
): Check[] {
  const found = (name: string): string => `${name}: ${properties[name] ?? NOTHING}`;
  return [
    ...Object.entries(set).map(([name, value]) =>
      check(`has ${name} ${value}`, hasValue(properties[name], value), found(name)),
    ),
    ...clear.map((name) => check(`has no ${name}`, properties[name] === undefined, found(name))),
  ];
}

/** One right wording, or the facts that every right wording has. */
function wordChecks({ after }: Scene, block: StateBlock, { text, says }: BlockChange): Check[] {
  const found = shownText(after, block.text);
  if (says) return factChecks(readBlock(after, block), says).map((entry) => ({ ...entry, found }));

  return text === undefined ? [] : [check(`says "${text}"`, isSameText(block.text, text), found)];
}

function placeCheck(scene: Scene, block: StateBlock, place: string): Check {
  const above = ancestorsOf(scene.after, block);
  const found = `under "${above[0]?.text ?? NOTHING}"`;

  if (!isKey(place)) {
    return check(
      `is under "${place}"`,
      above.some(({ text }) => isSameText(text, place)),
      found,
    );
  }

  const target = scene.blockOf(keyOf(place));
  return check(
    `is under "${shorten(target.text)}"`,
    above.some(({ uuid }) => uuid === target.uuid),
    found,
  );
}

function movedChecks(scene: Scene, block: StateBlock, { under, page }: BlockChange): Check[] {
  const title = scene.after.pages.get(block.page)?.title ?? NOTHING;
  return [
    ...(under === undefined ? [] : [placeCheck(scene, block, under)]),
    ...(page === undefined
      ? []
      : [check(`is on "${[page].flat().join('" or "')}"`, [page].flat().includes(title), `on "${title}"`)]),
  ];
}

/** The parts of the block that the task wanted to be different. */
function wantedParts(scene: Scene, { uuid }: StateBlock, change: BlockChange): string[] {
  const { set = {}, clear = [], text, says, under, page } = change;
  return [
    ...[...Object.keys(set), ...clear].map((name) => partOf(uuid, name)),
    ...((text ?? says) === undefined ? [] : [textPart(uuid)]),
    // What is under a moved block goes with it to the other page.
    ...((under ?? page) === undefined
      ? []
      : oldSubtree(scene, scene.blockOf(change.block)).map((block) => placePart(block.uuid))),
  ];
}

export function checkBlock(scene: Scene, change: BlockChange): Verdict {
  const before = scene.blockOf(change.block);
  const after = scene.after.blocks.get(before.uuid);
  const label = `"${shorten(shownText(scene.before, before.text))}"`;

  if (change.gone) {
    return {
      checks: about(label, [check('is deleted', !after, 'still there')]),
      explained: oldSubtree(scene, before).map(({ uuid }) => gonePart(uuid)),
    };
  }

  if (!after) {
    return {
      checks: about(label, [check('is still there', false, 'deleted')]),
      explained: [gonePart(before.uuid)],
      lost: before.text,
    };
  }

  const checks = [
    ...valueChecks(after.properties, change),
    ...wordChecks(scene, after, change),
    ...movedChecks(scene, after, change),
  ];
  return { checks: about(label, checks), explained: wantedParts(scene, before, change) };
}

export const hasValues = (properties: Properties, wanted: Properties): boolean =>
  Object.entries(wanted).every(([name, value]) => hasValue(properties[name], value));

const listValues = (properties: Properties): string =>
  Object.entries(properties)
    .map(([name, value]) => `${name} ${value}`)
    .join(' and ');

/** Checks that one change was made to all blocks that it is meant for. */
export function checkEvery({ before, after }: Scene, { every, set, count }: BulkChange): Verdict {
  const blocks = [...before.blocks.values()].filter(({ properties }) => hasValues(properties, every));
  if (blocks.length !== count) throw new Error(`${blocks.length} blocks have ${listValues(every)}, not ${count}`);

  const left = blocks.filter(({ uuid }) => !hasValues(after.blocks.get(uuid)?.properties ?? {}, set));
  const name = `all ${count} blocks with ${listValues(every)} have ${listValues(set)} now`;
  return {
    checks: [check(name, left.length === 0, `${left.length} of them do not`)],
    explained: blocks.flatMap(({ uuid }) => Object.keys(set).map((property) => partOf(uuid, property))),
  };
}

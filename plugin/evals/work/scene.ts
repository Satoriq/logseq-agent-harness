import { plain, says } from '../fact-matching.ts';
import { ancestorsOf, pageByTitle, shownText, storedLinks, subtreeOf } from '../practice/graph-state.ts';
import type { GraphState, StateBlock } from '../practice/graph-state.ts';
import { flattenPractice } from '../practice/practice-notes.ts';
import type { PracticeNotes } from '../practice/practice-notes.ts';
import type { Check, Fact, Scene } from './work-types.ts';

/** What the checks share: finding the places that a task names, and reading blocks as text. */

const KEY_MARK = '^';
const MAX_SHOWN_CHARS = 80;
const WHITESPACE = /\s+/gu;
const LAST_MARK = /[.:]$/u;
const HEADING_MARK = /^#+ /u;

export function makeScene(notes: PracticeNotes, before: GraphState, after: GraphState): Scene {
  return {
    ...{ before, after },
    blockOf: (key) => {
      const uuid = notes.blocksByKey.get(key)?.uuid;
      const block = uuid === undefined ? undefined : before.blocks.get(uuid);
      if (!block) throw new Error(`A task names ^${key}, which no block has`);

      return block;
    },
  };
}

/** One check. `found` says what is there instead. */
export const check = (name: string, isMet: boolean, found: string): Check => ({ name, isMet, found });

/** The same checks with the name of what they are about in front. */
export const about = (subject: string, checks: readonly Check[]): Check[] =>
  checks.map((entry) => ({ ...entry, name: `${subject} ${entry.name}` }));

export const isKey = (place: string): boolean => place.startsWith(KEY_MARK);
export const keyOf = (place: string): string => place.slice(KEY_MARK.length);

export function shorten(text: string): string {
  return text.length > MAX_SHOWN_CHARS ? `${text.slice(0, MAX_SHOWN_CHARS)}…` : text;
}

/** Without the marks and spaces that two people would write differently. */
export function normalText(text: string): string {
  return storedLinks(text).replace(WHITESPACE, ' ').trim().replace(HEADING_MARK, '').replace(LAST_MARK, '');
}

export const isSameText = (first: string, second: string): boolean =>
  normalText(first).toLowerCase() === normalText(second).toLowerCase();

/** A block as a person reads it, with its status and its other properties. */
export function readBlock(state: GraphState, { text, properties }: StateBlock): string {
  const facts = Object.entries(properties).map(([name, value]) => `${name} ${value}`);
  return [shownText(state, text), ...facts].join(', ');
}

export const readBlocks = (state: GraphState, blocks: readonly StateBlock[]): string =>
  blocks.map((block) => readBlock(state, block)).join('\n');

export function blocksOn(state: GraphState, title: string): StateBlock[] {
  const page = pageByTitle(state, title);
  return page ? [...state.blocks.values()].filter((block) => block.page === page.uuid) : [];
}

/** Is the block somewhere under "^key", or on the page with this title? */
export function standsAt({ after, blockOf }: Scene, block: StateBlock, place: string): boolean {
  if (!isKey(place)) return pageByTitle(after, place)?.uuid === block.page;

  const { uuid } = blockOf(keyOf(place));
  return ancestorsOf(after, block).some((above) => above.uuid === uuid);
}

/** The stored link to a page, or to a block that is named by "^key". */
export function linkTo({ after, blockOf }: Scene, place: string): string {
  return isKey(place)
    ? `[[${blockOf(keyOf(place)).uuid}]]`
    : `[[${pageByTitle(after, place)?.uuid ?? storedLinks(place)}]]`;
}

export const factName = (fact: Fact): string => [fact].flat().join(' / ');

export function hasFact(text: string, fact: Fact): boolean {
  const words = plain(text);
  return [fact].flat().some((way) => says(words, way));
}

/** One check for each fact, or a single one when only some of them are needed. */
export function factChecks(text: string, facts: readonly Fact[], atLeast?: number): Check[] {
  const missing = facts.filter((fact) => !hasFact(text, fact));

  if (atLeast === undefined) {
    return facts.map((fact) => check(`says ${factName(fact)}`, !missing.includes(fact), `it does not say it`));
  }

  const found = `missing: ${missing.map(factName).join('; ')}`;
  return [check(`says at least ${atLeast} of ${facts.length} facts`, facts.length - missing.length >= atLeast, found)];
}

/** Checks the links to pages, or to blocks that are named by "^key". */
export function linkChecks(scene: Scene, blocks: readonly StateBlock[], places: readonly string[]): Check[] {
  const stored = blocks.map(({ text }) => text).join('\n');
  return places.map((place) => {
    const name = isKey(place) ? `"${shorten(scene.blockOf(keyOf(place)).text)}"` : place;
    return check(`links to ${name}`, stored.includes(linkTo(scene, place)), 'no such link');
  });
}

/** Every block that was under this one at the start, and the block itself. */
export const oldSubtree = ({ before }: Scene, block: StateBlock): StateBlock[] => subtreeOf(before, block);

export function countWords(text: string): number {
  return text.trim() === '' ? 0 : text.trim().split(WHITESPACE).length;
}

/** The uuids of all blocks in the notes by their keys, for finding out what the model has read. */
export function uuidsOf({ blocksByKey }: PracticeNotes, keys: readonly string[]): string[] {
  return keys.map((key) => {
    const block = blocksByKey.get(key);
    if (!block) throw new Error(`A task names ^${key}, which no block has`);

    return flattenPractice([block])[0]?.uuid ?? block.uuid;
  });
}

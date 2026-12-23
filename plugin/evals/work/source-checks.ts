import { ancestorsOf, pageByTitle } from '../practice/graph-state.ts';
import type { GraphState } from '../practice/graph-state.ts';
import { PRACTICE_TAGS } from '../practice/practice-constants.ts';
import { dayOfTitle } from '../practice/practice-notes.ts';

/** Which notes an answer names as its sources, and whether those links are worth anything. */

const BLOCK_LINK = /\(\(\s*([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\s*\)\)/giu;
/** In an answer by name, and in the text of a block by UUID. */
const PAGE_LINK = /\[\[([^[\]]+)\]\]/gu;
const TAG_NAMES: ReadonlySet<string> = new Set([...PRACTICE_TAGS.keys()].map((name) => name.toLowerCase()));

export type Sources = {
  /** The pages that the answers lead to: by their name, or by one of their blocks. */
  pages: ReadonlySet<string>;
  /** Links that lead nowhere, and links to notes that the model never got. */
  bad: string[];
};

/** The graph before and after, and the UUIDs of the notes that the model got. */
export type SeenNotes = { start: GraphState; state: GraphState; got: ReadonlySet<string> };

const targetsIn = (text: string, link: RegExp): string[] => [
  ...new Set([...text.matchAll(link)].map(([, target = '']) => target.trim())),
];

/** With each note, the model also gets the lines above it and the names of the notes that it links to. */
function knownWith(state: GraphState, uuid: string): string[] {
  const block = state.blocks.get(uuid);
  if (!block) return [uuid];

  return [uuid, ...targetsIn(block.text, PAGE_LINK), ...ancestorsOf(state, block).map((above) => above.uuid)];
}

/** A day has a page as soon as somebody opens it, and a tag has one of its own. */
const leadsSomewhere = (state: GraphState, title: string): boolean =>
  pageByTitle(state, title) !== undefined || dayOfTitle(title) !== null || TAG_NAMES.has(title.toLowerCase());

export function readSources(replies: readonly string[], { start, state, got }: SeenNotes): Sources {
  const text = replies.join('\n');
  const ids = targetsIn(text, BLOCK_LINK).map((id) => id.toLowerCase());
  const titles = targetsIn(text, PAGE_LINK);
  const known = new Set([...got].flatMap((uuid) => knownWith(state, uuid)));
  const pageOf = (id: string): string | undefined => state.blocks.get(id)?.page ?? state.pages.get(id)?.uuid;
  const isNew = (id: string): boolean => !start.blocks.has(id) && !start.pages.has(id);
  const badBlocks = ids.filter((id) => pageOf(id) === undefined || !(known.has(id) || isNew(id)));
  const badTitles = titles.filter((title) => !leadsSomewhere(state, title));
  const pages = [...ids.map(pageOf), ...titles.map((title) => pageByTitle(state, title)?.uuid)];
  return {
    pages: new Set(pages.flatMap((page) => page ?? [])),
    bad: [...badTitles.map((title) => `[[${title}]]`), ...badBlocks.map((id) => `((${id}))`)],
  };
}

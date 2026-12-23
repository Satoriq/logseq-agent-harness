import { readFile } from 'node:fs/promises';
import type { PracticeNotes } from '../practice/practice-notes.ts';
import { PAGE_KIND, TOOL_ERROR } from './tool-constants.ts';
import type { SearchWay } from './tool-constants.ts';

const SEARCHES_FILE = new URL('./searches.json', import.meta.url);

/** One search as a model would write it, and the notes that hold what it is looking for. */
export type ToolSearch = {
  kind: string;
  query: string;
  /** The keys of notes, or the titles of pages. One of them is enough. */
  finds: string[];
};

export async function readToolSearches(): Promise<ToolSearch[]> {
  const kinds = JSON.parse(await readFile(SEARCHES_FILE, 'utf8')) as Record<string, Omit<ToolSearch, 'kind'>[]>;
  return Object.entries(kinds).flatMap(([kind, searches]) => searches.map((search) => ({ kind, ...search })));
}

/** The UUIDs of the notes or pages that a search wants. */
export function wantedUuids({ finds }: ToolSearch, { blocksByKey, pages }: PracticeNotes): string[] {
  return finds.map((name) => {
    const uuid = blocksByKey.get(name)?.uuid ?? pages.find(({ title }) => title === name)?.uuid;
    if (uuid === undefined) throw new Error(TOOL_ERROR.noNote(name));

    return uuid;
  });
}

/** Which searches a model could make with these words. */
export function waysFor({ kind }: ToolSearch, hasMeaning: boolean): SearchWay[] {
  if (kind === PAGE_KIND) return ['pages'];

  return hasMeaning ? ['words', 'meaning'] : ['words'];
}

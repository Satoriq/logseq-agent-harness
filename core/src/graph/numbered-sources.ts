import { isUuid } from '../shared/guards.ts';
import type { GNode } from './graph-entities-types.ts';

/**
 * A line that a model wrote from notes ends with small numbered links to them: "Chose oak [1]([[id]]) [2]([[id]])".
 * Logseq shows only the numbers, and keeps the notes as references of the line.
 */

const FIRST_LINK = /\s*\[\d{1,3}\]\(\[\[/u;
const LINKED_ID = /\[\d{1,3}\]\(\[\[([\da-f-]{36})\]\]\)/giu;

export function withNumberedSources(text: string, uuids: readonly string[]): string {
  return [text, ...uuids.map((uuid, index) => `[${index + 1}]([[${uuid}]])`)].join(' ');
}

export function withoutNumberedSources(title: string): string {
  const start = title.search(FIRST_LINK);
  return start === -1 ? title : title.slice(0, start);
}

/** The ids of the notes that a line rests on. Null when it has no numbered links. Empty when none of them is left. */
export function numberedSources({ title, refs, tags }: GNode): string[] | null {
  if (!FIRST_LINK.test(title)) return null;

  const tagIds = new Set(tags.map(({ id }) => id));
  const linked = refs.flatMap(({ id, uuid }) => (uuid === null || tagIds.has(id) ? [] : [uuid.toLowerCase()]));
  // The id of a deleted note stays in the text, but is no reference any more.
  const written = [...title.matchAll(LINKED_ID)].flatMap(([, uuid = '']) => (isUuid(uuid) ? [uuid.toLowerCase()] : []));
  return [...new Set([...linked, ...written])];
}

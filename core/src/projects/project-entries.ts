import { compareText } from '../graph/block-order.ts';
import { formatDate } from '../graph/graph-entities.ts';
import type { GNode } from '../graph/graph-entities.ts';
import { NOTHING_HIDDEN } from '../tools/block-text.ts';
import type { OutlineItem } from '../tools/graph-read-rendering.ts';
import { recordsOn, startOf } from './project-decisions.ts';
import { readRecord } from './project-records.ts';
import type { Day, ProjectRecord } from './project-records.ts';

/** One line of a list on a project's page, with everything under it. */
export type Entry = readonly OutlineItem[];

export function today(): Day {
  return formatDate(Date.now());
}

/** The blocks right under a heading, each with everything under it. Empty blocks say nothing. */
export function entriesOf(items: readonly OutlineItem[]): OutlineItem[][] {
  const entries: OutlineItem[][] = [];

  for (const item of items) {
    if (item.depth === 0) entries.push([]);
    if (item.node.title.trim() !== '') entries.at(-1)?.push(item);
  }

  return entries.filter((entry) => entry.length > 0);
}

/** For choosing and sorting only: these records keep the names of links that a model may not see. */
export function recordsOf(entries: readonly Entry[]): ProjectRecord[] {
  return entries.flatMap((entry) => readRecord(entry, NOTHING_HIDDEN) ?? []);
}

/** The entries that still hold or will, newest first, and how many no longer do. Lines of one day keep their order. */
export function currentEntries<T extends Entry>(entries: readonly T[], day: Day): { current: T[]; overCount: number } {
  const records = new Map(recordsOf(entries).map((record) => [record.node.id, record]));
  const { ended, wrong } = recordsOn([...records.values()], { on: day, knownBy: day });
  const over = new Set([...ended.map(({ record }) => record), ...wrong].map(({ node }) => node.id));

  const dayOf = (entry: Entry): Day => {
    const record = records.get(entry[0]?.node.id ?? -1);
    return record ? startOf(record) : '';
  };

  const current = entries.filter(([first]) => first !== undefined && !over.has(first.node.id));
  return {
    current: current.sort((first, second) => compareText(dayOf(second), dayOf(first))),
    overCount: entries.length - current.length,
  };
}

/** When a line should be looked at again, if that day has come. */
export function dueReview(entry: Entry, day: Day): Day | null {
  const review = recordsOf([entry])[0]?.review ?? null;
  return review !== null && review <= day ? review : null;
}

export function nodesOf(entries: readonly Entry[]): GNode[] {
  return entries.flat().map(({ node }) => node);
}

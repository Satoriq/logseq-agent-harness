import { isPage } from '../graph/graph-entities.ts';
import type { GNode } from '../graph/graph-entities.ts';

/** Ordinary Logseq tasks that the user hands to the AI with a tag. Setting one to Doing starts it. */

export const JOB_TAG = 'job';

/** What a job's status means, by Logseq's own names. */
export const JOB_STATUS = {
  ready: 'Todo',
  working: 'Doing',
  forUser: 'In Review',
  done: 'Done',
  canceled: 'Canceled',
} as const;

const CLOSED: ReadonlySet<string> = new Set([JOB_STATUS.done, JOB_STATUS.canceled]);

export function isClosed(status: string | null): boolean {
  return status !== null && CLOSED.has(status);
}

/** A task is any block with a status. A page is never one here: an answer and subtasks go under a block. */
export function isJobTask(node: GNode): boolean {
  const { tags, status, createdFromProperty } = node;
  const isTagged = tags.some(({ title }) => title.toLowerCase() === JOB_TAG);
  return isTagged && status !== null && createdFromProperty === null && !isPage(node);
}

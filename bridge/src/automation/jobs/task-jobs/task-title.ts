import type { GNode } from '../../../../../core/src/graph/graph-entities.ts';
import { JOB_TAG } from '../../../../../core/src/jobs/task-jobs.ts';
import { blockName, NOTHING_HIDDEN } from '../../../../../core/src/tools/block-text.ts';
import { GraphReadCollector, hiddenRefTargets } from '../../../../../core/src/tools/graph-read-rendering.ts';
import type { Locality } from '../../../policy/privacy-policy/index.ts';
import { oneLine } from '../../../tools/graph-write-text.ts';
import { MAX_CHAT_TITLE_CHARS, UNNAMED_TASK } from './task-jobs-constants.ts';
import type { TaskJobDependencies } from './types.ts';

/** Logseq keeps a tag in the text as a link by id, which reads as #[[job]] with its name. */
const TAG_IN_TEXT = new RegExp(`#(?:\\[\\[${JOB_TAG}\\]\\]|${JOB_TAG}(?![\\p{L}\\p{N}_/-]))`, 'giu');
/** A link to a block is named with its id behind it, for tools. */
const BLOCK_HANDLE = /\s*\(id:[\da-f-]{36}\)/giu;

/** The task's text for the list of jobs, which only the user sees. */
export function taskTitle(node: GNode, hidden = NOTHING_HIDDEN): string {
  const text = blockName(node, hidden).replaceAll(BLOCK_HANDLE, '').replaceAll(TAG_IN_TEXT, '');
  return oneLine(text).slice(0, MAX_CHAT_TITLE_CHARS) || UNNAMED_TASK;
}

/** For the chat of a run. A model can read a chat again later, so pages it may not see have no name here. */
export async function chatTitle(
  { reader, policy, ensureGraph }: Pick<TaskJobDependencies, 'reader' | 'policy' | 'ensureGraph'>,
  node: GNode,
  locality: Locality,
): Promise<string> {
  const collector = new GraphReadCollector(policy, locality);
  return taskTitle(node, await hiddenRefTargets({ reader, policy, ensureGraph }, collector, [node]));
}

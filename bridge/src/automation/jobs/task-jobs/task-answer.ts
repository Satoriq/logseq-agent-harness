import { JOB_STATUS } from '../../../../../core/src/jobs/task-jobs.ts';
import { TASK_NOTE, NEEDS_USER } from './task-jobs-constants.ts';

/** What the end of a run means for the task. */

export type TaskAnswer = { text: string; needsUser: boolean };
export type TaskResult = { status: string; note?: string };

/** Small models like to put the word in bold, in quotes or before a colon. */
const NEEDS_USER_MARK = new RegExp(`^[\\s*_\`"'#]*${NEEDS_USER}[\\s*_\`"':.!-]*`, 'u');

export function readAnswer(reply: string): TaskAnswer {
  const text = reply.replace(NEEDS_USER_MARK, '').trim();
  return { text, needsUser: NEEDS_USER_MARK.test(reply) };
}

/** Done only when nothing is left: a subtask that is open, waits for the user or was hidden keeps it in review. */
export function taskResult(needsUser: boolean, left: { open: number; forUser: number; hidden: number }): TaskResult {
  const { open, forUser, hidden } = left;
  const notes = [hidden > 0 && TASK_NOTE.hiddenSteps(hidden), open > 0 && TASK_NOTE.openSteps(open)].filter(Boolean);
  if (notes.length > 0) return { status: JOB_STATUS.forUser, note: notes.join(' ') };

  return needsUser || forUser > 0
    ? { status: JOB_STATUS.forUser, note: TASK_NOTE.forUser }
    : { status: JOB_STATUS.done };
}

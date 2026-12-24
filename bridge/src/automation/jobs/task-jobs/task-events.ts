import { JOB_STATUS } from '../../../../../core/src/jobs/task-jobs.ts';

/** What a new status of a tagged task means for its job. */

export type TaskEvent = 'start' | 'cancel' | 'stop' | null;

export type StatusChange = {
  /** The status seen last. Undefined for a task that is seen for the first time. */
  before: string | null | undefined;
  status: string | null;
  isRunning: boolean;
  /** The AI wrote to the task after it was last seen, so the change is not the user's. */
  isByAi: boolean;
};

/** A run has the task in one of these. */
const RUNNING_STATUSES: ReadonlySet<string | null> = new Set([JOB_STATUS.working, JOB_STATUS.forUser]);

export function taskEvent({ before, status, isRunning, isByAi }: StatusChange): TaskEvent {
  if (status === before || isByAi) return null;
  if (isRunning) return RUNNING_STATUSES.has(status) ? null : 'stop';

  // A run that did not begin yet is not wanted any more once the task leaves Doing.
  return status === JOB_STATUS.working ? 'start' : 'cancel';
}

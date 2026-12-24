import type { JobRun } from './scheduled-jobs.ts';

/** A task in Logseq that the user gave a tag, so that setting it to Doing makes the AI do it. */
export type TaskJob = {
  /** The task's own id in Logseq. */
  id: string;
  title: string;
  status: string;
  /** It is set to Doing, and starts as soon as no other job is working. */
  isQueued: boolean;
  /** Newest first. */
  runs: JobRun[];
};

export const TASK_JOB_ACTIONS = ['run', 'stop'] as const;
export type TaskJobAction = (typeof TASK_JOB_ACTIONS)[number];

export type TaskJobList = { tag: string; tasks: TaskJob[] };

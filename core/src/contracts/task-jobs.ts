import type { DefaultModel } from './default-model.ts';
import type { DailyRunLimit, JobRun } from './scheduled-jobs.ts';
import type { ToolAutoApprove } from './tool.ts';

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

/** Set once for all tasks with the tag in a graph. */
export type TaskJobRules = {
  /** The kinds of changes that need no card. */
  allow: ToolAutoApprove;
  web: boolean;
  /** Null for the default model of new chats. */
  model: DefaultModel | null;
  /** Runs of one task a day, in case something keeps setting it to Doing. */
  maxPerDay: DailyRunLimit;
  /** Whether the result is written under the task. The chat of the run has it in any case. */
  savesResult: boolean;
};

export const DEFAULT_TASK_RUNS_PER_DAY = 20;

/** An older Orchestrator sends no `rules`. */
export type TaskJobList = { tag: string; tasks: TaskJob[]; rules?: TaskJobRules };

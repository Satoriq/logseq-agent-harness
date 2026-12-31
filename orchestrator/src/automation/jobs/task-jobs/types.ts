import type { ApprovalView } from '../../../../../core/src/contracts/approval.ts';
import type { DefaultModel } from '../../../../../core/src/contracts/default-model.ts';
import type { JobRun, JobRunState } from '../../../../../core/src/contracts/scheduled-jobs.ts';
import type { TaskJobRules } from '../../../../../core/src/contracts/task-jobs.ts';
import type { ToolOutput } from '../../../../../core/src/contracts/tool.ts';
import type { Locality } from '../../../policy/privacy-policy/index.ts';
import type { JobDependencies } from '../types.ts';

/** What tagged tasks use. The user sets none of it for a single task, only for all of them. */
export type TaskJobSettings = {
  /** What a new chat starts with now. */
  defaultModel: () => Promise<DefaultModel>;
  /** What the user set in the Jobs window. */
  rules: () => Promise<TaskJobRules>;
  saveRules: (value: unknown) => Promise<TaskJobRules>;
  /** A block with everything under it, as a model at this locality may see it. */
  read: (uuid: string, locality: Locality) => Promise<ToolOutput>;
};

/** `file` is the list of tagged tasks, which is not that of the other jobs. */
export type TaskJobDependencies = Omit<JobDependencies, 'writable'> & {
  settings: TaskJobSettings;
  /** The jobs from the Jobs window: a task waits while one works, and their own tasks are not taken for tagged ones. */
  scheduled: { isWorking: () => Promise<boolean>; taskIds: () => Promise<ReadonlySet<string>> };
};

export type TaskRunOptions = {
  uuid: string;
  graph: string;
  run: JobRun;
  /** The user stopped it, here or by moving the task out of Doing. */
  isStopped: () => boolean;
  onCard: (card: ApprovalView | undefined, chatId: string) => void;
};

/** `status` is what the task has to say after the run. */
export type TaskRunOutcome = { state: JobRunState; status: string; note?: string };

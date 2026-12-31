import { JOB_CHECK_SECONDS } from './schedule-constants.ts';
import type { TriggerRule } from '../jobs/trigger-rule.ts';
import type { ModelChoice } from './orchestrator-settings.ts';
import type { Effort } from './provider.ts';
import type { ToolAutoApprove } from './tool.ts';

/** Work that the AI does by itself: at a time, again and again, or when a note changes. */

/** The Logseq page with one task for each job. */
export const JOBS_PAGE = 'AI jobs';

export const JOB_LIMIT = {
  jobs: 50,
  nameChars: 80,
  instructionChars: 4_000,
  /** Runs that a job keeps in its list. */
  runs: 20,
  everyHours: 23,
  everyWeeks: 12,
  runsPerDay: 50,
  /** A day. */
  waitMinutes: 1_440,
} as const;

/** `days` count from Sunday (0) to Saturday (6). `time` is local time, "08:00". */
export type RepeatRule =
  | { unit: 'hours'; every: number }
  | { unit: 'weeks'; every: number; days: number[]; time: string }
  /** On a day that a month doesn't have, such as the 31st, it runs on the last one. */
  | { unit: 'months'; day: number; time: string };

export type JobStart =
  | { on: 'once'; at: number }
  | { on: 'repeat'; repeat: RepeatRule }
  /** Without `waitMinutes` it starts as soon as the user seems to be done with the note. */
  | { on: 'change'; rule: TriggerRule; waitMinutes?: number };

/** Whether a job has tools that change notes at all. */
export const JOB_PERMISSIONS = ['read', 'change'] as const;
export type JobPermission = (typeof JOB_PERMISSIONS)[number];

/** Where the answer goes. The chat of the run has it in any case. */
export const JOB_PLACES = ['task', 'note', 'journal', 'chat'] as const;
export type JobPlace = (typeof JOB_PLACES)[number];

/** What the job reads first. */
export type JobSource = { from: 'nothing' } | { from: 'journal' } | { from: 'page'; title: string };

export type DailyRunLimit = number | 'unlimited';

export { JOB_CHECK_SECONDS };

export type JobCheckSeconds = (typeof JOB_CHECK_SECONDS)[number];

export type JobSettings = {
  /** Omitted for the original scheduler and condition check defaults. */
  checkEverySeconds?: JobCheckSeconds;
  name: string;
  instructions: string;
  start: JobStart;
  model: ModelChoice;
  effort: Effort;
  source: JobSource;
  /** The page id of a project. */
  project: string | null;
  permission: JobPermission;
  /**
   * The kinds of changes that need no card. They are the job's own: what a chat may do without asking says nothing
   * about it. A change with a warning asks in any case.
   */
  allow: ToolAutoApprove;
  web: boolean;
  place: JobPlace;
  /** Logseq or the Mac was off at the time: run as soon as possible, or wait for the next time. */
  runsMissed: boolean;
  /** Skip a run when no note has changed since the last one. */
  onlyAfterChanges: boolean;
  maxPerDay: DailyRunLimit;
};

export type JobRunState = 'working' | 'waiting' | 'done' | 'nothing' | 'skipped' | 'stopped' | 'failed';

export type JobRun = {
  id: string;
  startedAt: number;
  endedAt?: number;
  state: JobRunState;
  /** Why it was skipped or failed. */
  note?: string;
  chatId?: string;
  /** The block with the answer. */
  block?: string;
  /** Changes the user or the job's permission let through. */
  changes?: number;
};

export type ScheduledJob = JobSettings & {
  id: string;
  createdAt: number;
  state: 'on' | 'paused' | 'finished';
  /** Why it is paused, when the user didn't pause it here. */
  note?: string;
  nextRunAt: number | null;
  /** The job's task in Logseq. */
  task?: string;
  /** Newest first. */
  runs: JobRun[];
};

export type JobAction = 'run' | 'stop' | 'pause' | 'resume';

/** What a condition says about the page that is open, before its job is saved. */
export type ConditionTrial = {
  /** Notes it was asked about. */
  checked: number;
  count: number;
  /** The text of the first ones that fit. */
  examples: string[];
};

export type JobList = {
  jobs: ScheduledJob[];
  /** Whether notes that change have to be reported to the Orchestrator. */
  watchesNotes: boolean;
};

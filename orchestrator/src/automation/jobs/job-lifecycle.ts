import { randomUUID } from 'node:crypto';
import { forgetRunChats } from './forget-run-chats.ts';
import { addRun } from './job-store.ts';
import { MS_PER_SECOND } from '../../../../core/src/shared/units.ts';
import type { JobRun } from '../../../../core/src/contracts/scheduled-jobs.ts';
import { nextRunTime } from '../../../../core/src/jobs/job-schedule.ts';
import { isRunning } from './job-store.ts';
import { JOB_NOTE, MAX_FAILURES } from './jobs-constants.ts';
import type { JobDependencies, StoredJob } from './types.ts';

/** Check each job on its own clock. A due job stays ready while another run owns the worker. */
export function due(
  job: StoredJob,
  checkDefaults: boolean,
  { now, nextRunCheck }: { now: number; nextRunCheck: WeakMap<StoredJob, number> },
): boolean {
  if (job.state !== 'on' || isRunning(job.runs[0])) return false;

  if (!job.checkEverySeconds) return checkDefaults && job.nextRunAt !== null && job.nextRunAt <= now;

  const interval = job.checkEverySeconds * MS_PER_SECOND;
  if (now < (nextRunCheck.get(job) ?? job.createdAt + interval)) return false;
  if (job.nextRunAt !== null && job.nextRunAt <= now) return true;

  nextRunCheck.set(job, now + interval);
  return false;
}

export function countFailures(stored: StoredJob, { state }: JobRun): void {
  const job = stored;

  if (state !== 'failed') {
    job.failures = 0;
    return;
  }

  job.failures += 1;
  if (job.failures >= MAX_FAILURES && job.state === 'on') pause(job, JOB_NOTE.failing);
}

export function finishOnce(stored: StoredJob): void {
  const job = stored;
  if (job.start.on === 'once' && job.state === 'on' && job.nextRunAt === null) job.state = 'finished';
}

export function pause(stored: StoredJob, note?: string): void {
  Object.assign(stored, { state: 'paused', nextRunAt: null, pending: [], watched: [], note });
}

export function claimRun(stored: StoredJob, now: number, nextRunCheck: WeakMap<StoredJob, number>) {
  const job = stored;
  // Claimed before anything starts.
  const note = job.pending.shift();

  if (job.checkEverySeconds) {
    nextRunCheck.set(job, job.pending.length ? now : now + job.checkEverySeconds * MS_PER_SECOND);
  }

  job.nextRunAt = job.pending.length > 0 ? now : nextRunTime(job.start, now, job.createdAt);

  return note;
}

export function recordSkip(
  stored: StoredJob,
  { now, reason }: { now: number; reason: string },
  dependencies: JobDependencies,
) {
  const job = stored;
  job.pending = [];
  if (job.start.on === 'change') job.nextRunAt = null;

  const skipped: JobRun = { id: randomUUID(), startedAt: now, endedAt: now, state: 'skipped', note: reason };
  forgetRunChats(dependencies, addRun(job, skipped));
  finishOnce(job);
}

export function beginRun(
  stored: StoredJob,
  { today, now }: { today: number; now: number },
  dependencies: JobDependencies,
) {
  const job = stored;

  const run: JobRun = { id: randomUUID(), startedAt: now, state: 'working' };
  const runs = job.today?.day === today ? job.today.runs : 0;
  job.today = { day: today, runs: runs + 1 };
  forgetRunChats(dependencies, addRun(job, run));
  return run;
}

import { readFile } from 'node:fs/promises';
import { JOB_LIMIT } from '../../../../core/src/contracts/scheduled-jobs.ts';
import type { JobRun, JobSettings, ScheduledJob } from '../../../../core/src/contracts/scheduled-jobs.ts';
import { omitKeys } from '../../../../core/src/shared/objects.ts';
import { writeFileAtomic } from '../../configuration/orchestrator-configuration/index.ts';
import { JOB_NOTE } from './jobs-constants.ts';
import type { StoredJob } from './types.ts';

/** The jobs on disk. Only the owner can read the file, because it holds the user's instructions. */

export function isRunning(run: JobRun | undefined): run is JobRun {
  return run?.state === 'working' || run?.state === 'waiting';
}

/** Until Orchestrator 0.28.167, "ask" and "add" said what the two settings say now. */
function currentPermission({ permission, allow }: StoredJob): Pick<JobSettings, 'permission' | 'allow'> {
  const saved: string = permission;
  return {
    permission: saved === 'read' ? 'read' : 'change',
    allow: (allow as JobSettings['allow'] | undefined) ?? { writes: saved === 'add', edits: false, deletes: false },
  };
}

type OldCondition = { field: string; value: string; not?: true };
const OLD_CONDITION: Readonly<Record<string, (value: string) => string>> = {
  text: (value) => `contains(note.text, ${value})`,
  page: (value) => `contains(page.title, ${value})`,
  tag: (value) => `has(note.tags, ${value})`,
  status: (value) => `has([note.status], ${value})`,
  assignee: (value) => `has(note.assignees, ${value})`,
};

/** Until Orchestrator 0.28.167, a list of conditions stood where the code is now. It started again with every change. */
function currentStart({ start }: StoredJob): JobSettings['start'] {
  const rule = start.on === 'change' ? (start.rule as { on: string; all?: OldCondition[] }) : null;
  if (rule?.on !== 'note') return start;

  const parts = (rule.all ?? []).map(({ field, value, not }) => {
    const test = OLD_CONDITION[field]?.(JSON.stringify(value)) ?? 'false';
    return not ? `!${test}` : test;
  });
  const code = [...parts, 'minutesSince(note.changedAt) >= 1'].join(' && ');
  return { on: 'change', rule: { on: 'code', per: 'note', code, about: '' } };
}

/** What was running when the Orchestrator stopped is not running any more. Its next time was saved before it began. */
function afterRestart(job: StoredJob): StoredJob {
  return {
    ...job,
    ...currentPermission(job),
    start: currentStart(job),
    runs: job.runs.map((run) =>
      isRunning(run) ? { ...run, state: 'failed', endedAt: run.startedAt, note: JOB_NOTE.restarted } : run,
    ),
  };
}

export function forPanel(job: StoredJob): ScheduledJob {
  return omitKeys(job, ['graph', 'known', 'pending', 'watched', 'failures', 'lastEndedAt', 'today', 'shown']);
}

/** Adds a run in front and returns the ones that no longer fit. A repeated reason to skip stays one line. */
export function addRun(stored: StoredJob, run: JobRun): JobRun[] {
  const job = stored;
  const [last] = job.runs;
  if (run.state === 'skipped' && last?.state === 'skipped' && last.note === run.note) job.runs.shift();

  job.runs.unshift(run);
  return job.runs.splice(JOB_LIMIT.runs);
}

export class JobStore {
  readonly #file: string;
  #jobs: Promise<StoredJob[]> | undefined;
  #saving: Promise<void> = Promise.resolve();

  constructor(file: string) {
    this.#file = file;
  }

  all(): Promise<StoredJob[]> {
    this.#jobs ??= this.#load();
    return this.#jobs;
  }

  async get(id: string): Promise<StoredJob | undefined> {
    return (await this.all()).find((job) => job.id === id);
  }

  /** One write after another, each with what is true then. */
  async save(): Promise<void> {
    const jobs = await this.all();
    const write = this.#saving.then(() => writeFileAtomic(this.#file, `${JSON.stringify(jobs, null, 2)}\n`));
    this.#saving = write.catch(() => undefined);
    await write;
  }

  async #load(): Promise<StoredJob[]> {
    let text: string;

    try {
      text = await readFile(this.#file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];

      throw error;
    }

    const saved = JSON.parse(text) as unknown;
    if (!Array.isArray(saved)) throw new Error('the list of jobs is damaged');

    return (saved as StoredJob[]).map(afterRestart);
  }
}

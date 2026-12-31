import { readFile } from 'node:fs/promises';
import { JOB_LIMIT } from '../../../../../core/src/contracts/scheduled-jobs.ts';
import type { JobRun } from '../../../../../core/src/contracts/scheduled-jobs.ts';
import { isClosed } from '../../../../../core/src/jobs/task-jobs.ts';
import { writeFileAtomic } from '../../../configuration/orchestrator-configuration/index.ts';
import { isRunning } from '../job-store.ts';
import { JOB_NOTE } from '../jobs-constants.ts';
import { MAX_CLOSED_TASKS } from './task-jobs-constants.ts';

/** What the Orchestrator keeps about a tagged task: ids, statuses and its runs. Its text stays in Logseq. */
export type StoredTask = {
  id: string;
  graph: string;
  createdAt: number;
  /** Its status when it was last looked at. Left out while a report from the panel is still to come. */
  seen?: { status: string; at: number };
  /** When the user set it to Doing. Null when it doesn't wait for a run. */
  queuedAt: number | null;
  /** Its last run ended while nobody could write its status, so it still says Doing. */
  isInterrupted?: boolean;
  today?: { day: number; runs: number };
  runs: JobRun[];
};

function lastActive({ createdAt, runs }: StoredTask): number {
  return runs[0]?.endedAt ?? runs[0]?.startedAt ?? createdAt;
}

/** What was running when the Orchestrator stopped is not running any more. */
function afterRestart(task: StoredTask): StoredTask {
  const [run, ...earlier] = task.runs;
  if (!isRunning(run)) return task;

  const ended: JobRun = { ...run, state: 'failed', endedAt: run.startedAt, note: JOB_NOTE.restarted };
  return { ...task, isInterrupted: true, runs: [ended, ...earlier] };
}

/** Adds a run in front and returns the ones that no longer fit. */
export function addTaskRun({ runs }: StoredTask, run: JobRun): JobRun[] {
  runs.unshift(run);
  return runs.splice(JOB_LIMIT.runs);
}

export class TaskJobStore {
  readonly #file: string;
  #tasks: Promise<StoredTask[]> | undefined;
  #saving: Promise<void> = Promise.resolve();

  constructor(file: string) {
    this.#file = file;
  }

  /** The list itself, so a change to a task is kept with the next `save`. */
  all(): Promise<StoredTask[]> {
    this.#tasks ??= this.#load();
    return this.#tasks;
  }

  async of(graph: string | null): Promise<StoredTask[]> {
    return (await this.all()).filter((task) => task.graph === graph);
  }

  async with(id: string): Promise<StoredTask[]> {
    return (await this.all()).filter((task) => task.id === id);
  }

  async add(task: StoredTask): Promise<void> {
    (await this.all()).push(task);
  }

  async remove(task: StoredTask): Promise<void> {
    const tasks = await this.all();
    const index = tasks.indexOf(task);
    if (index !== -1) tasks.splice(index, 1);
  }

  /** Forgets the tasks that were closed longest ago. */
  async trim(graph: string): Promise<void> {
    const closed = (await this.of(graph)).filter(
      ({ seen, runs }) => isClosed(seen?.status ?? null) && !isRunning(runs[0]),
    );
    const newestFirst = closed.toSorted((first, second) => lastActive(second) - lastActive(first));
    for (const task of newestFirst.slice(MAX_CLOSED_TASKS)) await this.remove(task);
  }

  /** One write after another, each with what is true then. */
  async save(): Promise<void> {
    const tasks = await this.all();
    const write = this.#saving.then(() => writeFileAtomic(this.#file, `${JSON.stringify(tasks, null, 2)}\n`));
    this.#saving = write.catch(() => undefined);
    await write;
  }

  async #load(): Promise<StoredTask[]> {
    let text: string;

    try {
      text = await readFile(this.#file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];

      throw error;
    }

    const saved = JSON.parse(text) as unknown;
    if (!Array.isArray(saved)) throw new Error('the list of job tasks is damaged');

    return (saved as StoredTask[]).map(afterRestart);
  }
}

import { JOBS_PAGE } from '../../../../core/src/contracts/scheduled-jobs.ts';
import type { GNode } from '../../../../core/src/graph/graph-entities.ts';
import { inertGraphText } from '../../../../core/src/shared/inert-text.ts';
import { MS_PER_MINUTE } from '../../../../core/src/shared/units.ts';
import { SCHEDULED_IDENT } from '../../graph/graph-idents.ts';
import { log } from '../../observability/orchestrator-logger/index.ts';
import { safeException } from '../../observability/orchestrator-logger/graph-exception.ts';
import { statusToken } from '../../tools/graph-write-tools/block-edit.ts';
import { GraphWriter } from '../../tools/graph-write-tools/graph-writer.ts';
import type { WriteToolDeps } from '../../tools/graph-write-tools/index.ts';
import { oneLine } from '../../tools/graph-write-text.ts';
import type { StoredJob, TaskState } from './types.ts';

/**
 * Each job is a task on the page "AI jobs", so its next run is in Logseq's own calendar and lists. The task
 * can pause a job or move its next run. What the job does, and what it may do, is only in the Orchestrator's file:
 * whoever can write a note can't give a job other instructions.
 */

const STATUS = { on: 'Todo', working: 'Doing', waiting: 'In Review', paused: 'Canceled', finished: 'Done' } as const;
const CLOSED: ReadonlySet<string> = new Set([STATUS.paused, STATUS.finished]);
const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}))?$/u;

/** What the user did to a job's task. */
export type TaskChange = { kind: 'gone' } | { kind: 'pause' } | { kind: 'resume' } | { kind: 'move'; to: number };

function minuteOf(moment: number | null): number | null {
  return moment === null ? null : Math.floor(moment / MS_PER_MINUTE);
}

function stateFor(job: StoredJob): TaskState {
  const [run] = job.runs;
  const running = run?.state === 'working' || run?.state === 'waiting' ? run.state : undefined;
  return {
    name: oneLine(inertGraphText(job.name)),
    status: STATUS[running ?? job.state],
    scheduled: job.state === 'on' ? job.nextRunAt : null,
  };
}

/** The reader gives a date with minutes, in local time. */
function scheduledOf(node: GNode): number | null {
  const entry = node.properties.find(({ info }) => info.ident === SCHEDULED_IDENT);
  const match = DATE_TIME.exec(entry?.values[0]?.text ?? '');
  if (!match) return null;

  const [year = 0, month = 1, day = 1, hours = 0, minutes = 0] = match.slice(1).map((part) => Number(part ?? 0));
  return new Date(year, month - 1, day, hours, minutes).getTime();
}

function statusChange({ state, shown }: StoredJob, status: string | null): TaskChange | null {
  if (status === shown?.status) return null;
  if (status === null || CLOSED.has(status)) return state === 'on' ? { kind: 'pause' } : null;

  return state === 'paused' ? { kind: 'resume' } : null;
}

export function taskChange(job: StoredJob, node: GNode | undefined, now: number): TaskChange | null {
  const { shown, state } = job;
  if (!node) return { kind: 'gone' };
  if (!shown) return null;

  const change = statusChange(job, node.status);
  if (change || state !== 'on') return change;

  const scheduled = scheduledOf(node);
  const isMoved = scheduled !== null && minuteOf(scheduled) !== minuteOf(shown.scheduled);
  return isMoved && scheduled > now ? { kind: 'move', to: scheduled } : null;
}

function isSame(first: TaskState | undefined, second: TaskState): boolean {
  return (
    first?.name === second.name &&
    first.status === second.status &&
    minuteOf(first.scheduled) === minuteOf(second.scheduled)
  );
}

function taskOptions({ status, scheduled }: TaskState): Record<string, string> {
  return {
    status: statusToken(status),
    ...(scheduled === null ? {} : { scheduled: new Date(scheduled).toISOString() }),
  };
}

export class JobTasks {
  readonly #writes: WriteToolDeps;
  readonly #isWritable: () => boolean;
  /** One after another, so that a job never gets two tasks. */
  #writing: Promise<void> = Promise.resolve();

  constructor(writes: WriteToolDeps, isWritable: () => boolean) {
    this.#writes = writes;
    this.#isWritable = isWritable;
  }

  /** Makes the task say what the job is doing. A job runs without its task too, so a failure is only logged. */
  show(job: StoredJob): Promise<void> {
    this.#writing = this.#writing
      .then(() => this.#write(job))
      .catch((error: unknown) => log.warn('could not update the task of a job', safeException(error)));
    return this.#writing;
  }

  /** The job is deleted. Its task stays with the earlier answers, and is closed. */
  close(job: StoredJob): Promise<void> {
    return this.show({ ...job, state: 'paused', runs: [] });
  }

  async #write(stored: StoredJob): Promise<void> {
    const job = stored;
    const wanted = stateFor(job);
    if (!this.#isWritable() || job.graph !== this.#writes.graph || (job.task && isSame(job.shown, wanted))) return;

    await this.#writes.ensureGraph();
    const writer = GraphWriter.forOpenGraph(this.#writes);

    if (job.task) {
      const clears = wanted.scheduled === null ? { 'no-scheduled': true } : {};
      await writer.apply(['upsert', 'task'], { uuid: job.task, ...taskOptions(wanted), ...clears });

      if (job.shown?.name !== wanted.name) {
        await writer.apply(['upsert', 'block'], { uuid: job.task, content: wanted.name });
      }
    } else {
      const task = await this.#create(writer, wanted);
      if (task) job.task = task;
    }

    job.shown = wanted;
  }

  async #create(writer: GraphWriter, state: TaskState): Promise<string | undefined> {
    if (!(await this.#writes.reader.pageByTitle(JOBS_PAGE))) {
      await writer.apply(['upsert', 'page'], { page: JOBS_PAGE });
    }

    const options = { 'target-page': JOBS_PAGE, content: state.name, ...taskOptions(state) };
    const added = await writer.apply(['upsert', 'task'], options);
    const [uuid] = await writer.resultUuids(added);
    return uuid;
  }
}

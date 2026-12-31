import { chainOf } from '../../../../../core/src/graph/graph-entities.ts';
import type { GNode } from '../../../../../core/src/graph/graph-entities.ts';
import { isClosed, isJobTask, JOB_STATUS, JOB_TAG } from '../../../../../core/src/jobs/task-jobs.ts';
import { isRunning } from '../job-store.ts';
import { taskEvent } from './task-events.ts';
import type { TaskEvent } from './task-events.ts';
import type { StoredTask, TaskJobStore } from './task-job-store.ts';
import { MAX_TAGGED_TASKS, REPORTED_SOON_MS, SCAN_EVERY_MS, UNNAMED_TASK } from './task-jobs-constants.ts';
import { TaskStatuses } from './task-statuses.ts';
import { taskTitle } from './task-title.ts';
import type { TaskJobDependencies } from './types.ts';

/** What Logseq answers while nothing has the tag yet. */
const NO_SUCH_TAG = /not.found|doesn't exist|unknown/iu;

type Shown = { title: string; status: string };
type TaskControls = { stop: (task: StoredTask) => void; now: () => number };

/** Finds the tasks with the tag, and follows what the user does to them. Every method returns the tasks it changed. */
export class TaggedTasks {
  readonly #dependencies: TaskJobDependencies;
  readonly #store: TaskJobStore;
  readonly #controls: TaskControls;
  readonly #statuses: TaskStatuses;
  /** For the list. Kept in memory only, because the titles are the user's notes. */
  readonly #shown = new Map<string, Shown>();
  #scanned = { graph: '', at: 0 };

  constructor(dependencies: TaskJobDependencies, store: TaskJobStore, controls: TaskControls) {
    this.#dependencies = dependencies;
    this.#store = store;
    this.#controls = controls;
    this.#statuses = new TaskStatuses(dependencies.writes);
  }

  shown(id: string): Shown {
    return this.#shown.get(id) ?? { title: UNNAMED_TASK, status: '' };
  }

  /** Looks for tasks that were tagged, or lost the tag, while nobody reported it. Starts nothing. */
  async scan(): Promise<StoredTask[]> {
    const { reader, ensureGraph } = this.#dependencies;
    const now = this.#controls.now();
    if (this.#scanned.graph === this.#dependencies.graph() && now - this.#scanned.at < SCAN_EVERY_MS) return [];

    await ensureGraph();
    const graph = this.#dependencies.graph();
    if (graph === null) return [];

    this.#scanned = { graph, at: now };
    const ids = await this.#taggedIds();
    const tagged = await this.#tasksIn(await reader.byIds(ids));
    const known = await this.#store.of(graph);
    // The newest ones only: an older task may still be there.
    const missing = ids.length < MAX_TAGGED_TASKS ? known.filter(({ id }) => !tagged.has(id)) : [];
    await this.#forget(missing);

    const changed = [...missing];

    for (const [id, node] of tagged) {
      const task = known.find((candidate) => candidate.id === id);
      const isNews = task ? await this.#noteStatus(task, node) : await this.#found(id, node, graph);
      if (isNews) changed.push(...(await this.#store.with(id)));
    }

    return changed;
  }

  /** The panel reported these. A task that the user just set to Doing gets its place in the queue. */
  async look(uuids: readonly string[]): Promise<StoredTask[]> {
    if (uuids.length === 0) return [];

    await this.#dependencies.ensureGraph();
    const graph = this.#dependencies.graph();
    if (graph === null) return [];

    const tagged = await this.#tasksIn(await this.#dependencies.reader.byUuids(uuids));
    const known = (await this.#store.of(graph)).filter(({ id }) => uuids.includes(id));
    const changed = known.filter(({ id }) => !tagged.has(id));
    await this.#forget(changed);

    for (const [id, node] of tagged) {
      const task = known.find((candidate) => candidate.id === id) ?? (await this.#add(id, graph));
      this.#follow(task, node, await this.#isInsideRun(node, graph));
      changed.push(task);
    }

    return changed;
  }

  /** `from`: what the task has to say now. Without it, any status is replaced. */
  async setStatus(stored: StoredTask, to: string, from?: readonly string[]): Promise<void> {
    const task = stored;
    const { id: uuid, graph, seen } = task;
    // First, so that the report of this change isn't taken for the user's.
    task.seen = { status: to, at: this.#controls.now() };

    if (await this.#statuses.write({ uuid, to, graph, ...(from ? { from } : {}) })) {
      this.#show(uuid, { status: to });
      return;
    }

    if (seen) task.seen = seen;
    else delete task.seen;
  }

  /** By id. The task of a job from the Jobs window has a schedule of its own, so the tag changes nothing about it. */
  async #tasksIn(nodes: readonly GNode[]): Promise<Map<string, GNode>> {
    const scheduled = await this.#dependencies.scheduled.taskIds();
    const tasks = new Map<string, GNode>();

    for (const node of nodes) {
      const id = node.uuid?.toLowerCase();
      if (id && isJobTask(node) && !scheduled.has(id)) tasks.set(id, node);
    }

    return tasks;
  }

  async #taggedIds(): Promise<number[]> {
    return this.#dependencies.reader
      .listNodes({ tags: JOB_TAG, limit: MAX_TAGGED_TASKS })
      .catch((error: Error) => (NO_SUCH_TAG.test(error.message) ? [] : Promise.reject(error)));
  }

  async #add(id: string, graph: string): Promise<StoredTask> {
    const task: StoredTask = { id, graph, createdAt: this.#controls.now(), queuedAt: null, runs: [] };
    await this.#store.add(task);
    return task;
  }

  /** Tasks that are gone, or lost the tag or their status. What they are doing ends. */
  async #forget(tasks: readonly StoredTask[]): Promise<void> {
    for (const task of tasks) {
      this.#controls.stop(task);
      await this.#store.remove(task);
      this.#shown.delete(task.id);
    }
  }

  /** False for a task that was done before anyone looked. It is history. */
  async #found(id: string, node: GNode, graph: string): Promise<boolean> {
    if (isClosed(node.status)) return false;

    await this.#noteStatus(await this.#add(id, graph), node);
    return true;
  }

  /** True when the list has something new to show. A change from just now is left for the panel to report. */
  async #noteStatus(stored: StoredTask, node: GNode): Promise<boolean> {
    const task = stored;
    const status = node.status ?? '';
    const now = this.#controls.now();
    this.#show(task.id, { title: taskTitle(node), status });
    if (task.isInterrupted) return this.#putBack(task);
    if (isRunning(task.runs[0]) || task.seen?.status === status) return false;
    if (now - (node.updatedAt ?? 0) < REPORTED_SOON_MS) return false;

    task.seen = { status, at: now };
    return true;
  }

  /** Its run ended with the Orchestrator, or while another graph was open. Nobody works on it any more. */
  async #putBack(stored: StoredTask): Promise<boolean> {
    const task = stored;
    delete task.isInterrupted;
    await this.setStatus(task, JOB_STATUS.ready, [JOB_STATUS.working, JOB_STATUS.forUser]);
    return true;
  }

  #follow(stored: StoredTask, node: GNode, isInsideRun: boolean): void {
    const task = stored;
    const status = node.status ?? '';
    const event = taskEvent({
      ...{ before: task.seen?.status, status, isRunning: isRunning(task.runs[0]) },
      isByAi: this.#isByAi(task, node),
    });
    // The user took it up again, so there is nothing to put back.
    if (event !== null) delete task.isInterrupted;

    task.seen = { status, at: this.#controls.now() };
    this.#show(task.id, { title: taskTitle(node), status });
    this.#apply(task, isInsideRun && event === 'start' ? null : event);
  }

  #apply(stored: StoredTask, event: TaskEvent): void {
    const task = stored;
    if (event === 'start') task.queuedAt = this.#controls.now();
    else if (event === 'cancel') task.queuedAt = null;
    else if (event === 'stop') this.#controls.stop(task);
  }

  /** The AI wrote to it after it was last looked at. */
  #isByAi({ seen }: StoredTask, { id }: GNode): boolean {
    const writtenAt = this.#dependencies.actions.lastWrittenAt?.(id) ?? null;
    return writtenAt !== null && writtenAt >= (seen?.at ?? 0);
  }

  /** A task under one that is being done is part of that job already. */
  async #isInsideRun(node: GNode, graph: string): Promise<boolean> {
    const above = new Set(chainOf(node).map(({ uuid }) => uuid?.toLowerCase()));
    return (await this.#store.of(graph)).some(({ id, runs }) => above.has(id) && isRunning(runs[0]));
  }

  #show(id: string, change: Partial<Shown>): void {
    this.#shown.set(id, { ...this.shown(id), ...change });
  }
}

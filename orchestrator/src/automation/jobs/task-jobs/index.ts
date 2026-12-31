import { randomUUID } from 'node:crypto';
import type { ApprovalView } from '../../../../../core/src/contracts/approval.ts';
import { ORCHESTRATOR_EVENT } from '../../../../../core/src/contracts/orchestrator-events.ts';
import { INBOX_CHAT_ID } from '../../../../../core/src/contracts/fixed-chats.ts';
import type { Job as InboxJob } from '../../../../../core/src/contracts/inbox-jobs.ts';
import type { JobRun } from '../../../../../core/src/contracts/scheduled-jobs.ts';
import type { TaskJobAction, TaskJobList } from '../../../../../core/src/contracts/task-jobs.ts';
import { JobSettingsError } from '../../../../../core/src/jobs/job-settings.ts';
import { JOB_STATUS, JOB_TAG } from '../../../../../core/src/jobs/task-jobs.ts';
import { toJournalDay } from '../../../../../core/src/shared/journal-day.ts';
import { log } from '../../../observability/orchestrator-logger/index.ts';
import { safeException } from '../../../observability/orchestrator-logger/graph-exception.ts';
import { forgetRunChats } from '../forget-run-chats.ts';
import { isRunning } from '../job-store.ts';
import { JOB_ERROR, JOB_NOTE, TICK_MS } from '../jobs-constants.ts';
import { TaggedTasks } from './tagged-tasks.ts';
import { addTaskRun, TaskJobStore } from './task-job-store.ts';
import type { StoredTask } from './task-job-store.ts';
import { TaskRunner } from './task-run.ts';
import type { TaskJobDependencies, TaskRunOutcome } from './types.ts';

export type { TaskJobDependencies } from './types.ts';

type WaitingCard = { task: StoredTask; chatId: string; card: ApprovalView; since: number };

/**
 * The user's own tasks with the tag #job. Setting one to Doing makes the AI do it in a new chat, one task at a time.
 * Its text is the request, as with @ai in a note, so only a change by the user starts it, never one by the AI.
 */
export class TaskJobs {
  readonly #dependencies: TaskJobDependencies;
  readonly #store: TaskJobStore;
  readonly #tagged: TaggedTasks;
  readonly #runner: TaskRunner;
  readonly #cards = new Map<string, WaitingCard>();
  /** Runs that the user stopped and that have not ended yet. */
  readonly #stopped = new Set<string>();
  /** Reads and statuses, one after another, so that a task reported twice is seen once. */
  #checks: Promise<void> = Promise.resolve();
  #timer: NodeJS.Timeout | undefined;
  #isTicking = false;
  /** A run that ends after `stop` must not start the next one. */
  #isShutDown = false;

  constructor(dependencies: TaskJobDependencies) {
    this.#dependencies = dependencies;
    this.#store = new TaskJobStore(dependencies.file);
    this.#runner = new TaskRunner(dependencies);
    this.#tagged = new TaggedTasks(dependencies, this.#store, {
      stop: (task) => this.#stopRun(task),
      now: () => this.#now(),
    });
  }

  start(): void {
    this.#isShutDown = false;
    this.#timer ??= setInterval(() => void this.tick(), TICK_MS);
    this.#timer.unref();
  }

  stop(): void {
    this.#isShutDown = true;
    clearInterval(this.#timer);
    this.#timer = undefined;
  }

  // ---------- what the panel asks ----------

  /** The tagged tasks of the open graph, the newest first. */
  async list(): Promise<TaskJobList> {
    await this.#check(() => this.#tagged.scan());
    const tasks = await this.#store.of(this.#dependencies.graph());
    return {
      tag: JOB_TAG,
      rules: await this.#dependencies.settings.rules(),
      tasks: tasks
        .toSorted((first, second) => second.createdAt - first.createdAt)
        .map(({ id, queuedAt, runs }) => ({ ...this.#tagged.shown(id), id, isQueued: queuedAt !== null, runs })),
    };
  }

  /** For all tagged tasks of the open graph. A run that works now keeps what it began with. */
  async saveRules(value: unknown): Promise<void> {
    await this.#dependencies.ensureGraph();
    await this.#dependencies.settings.saveRules(value);
  }

  async act(id: string, action: TaskJobAction): Promise<void> {
    await this.#dependencies.ensureGraph();
    const task = (await this.#store.of(this.#dependencies.graph())).find((candidate) => candidate.id === id);
    if (!task) throw new JobSettingsError(JOB_ERROR.unknown);

    if (action === 'stop') return this.#stopByUser(task);
    if (!this.#dependencies.isLogseqOpen()) throw new JobSettingsError(JOB_ERROR.closed);
    if (isRunning(task.runs[0])) throw new JobSettingsError(JOB_ERROR.running);

    // The same as setting it to Doing in Logseq.
    await this.#setStatus(task, JOB_STATUS.working);
    task.queuedAt = this.#now();
    await this.#changed(task);
    await this.tick();
  }

  /** Whether a task is worked on now. One that waits for a card makes room for other jobs. */
  async isWorking(): Promise<boolean> {
    return (await this.#store.all()).some(({ runs }) => runs[0]?.state === 'working');
  }

  /** Cards of runs that wait for the user, as the Inbox shows them. */
  inbox(): InboxJob[] {
    const graph = this.#dependencies.graph();
    return [...this.#cards]
      .filter(([, { task }]) => task.graph === graph)
      .map(([id, { task, chatId, card, since }]) => ({
        ...{ id, key: id, block: task.id, page: '', text: this.#tagged.shown(task.id).title, comment: false },
        ...{ context: [], flow: 'reply', state: 'working', createdAt: since, updatedAt: since, chatId, card },
      }));
  }

  // ---------- what Logseq reports ----------

  /** Tasks that changed, by id only. What they say is read here. */
  async tasksChanged(uuids: readonly string[]): Promise<void> {
    await this.#check(() => this.#tagged.look(uuids.map((uuid) => uuid.toLowerCase())));
    await this.tick();
  }

  #check(find: () => Promise<StoredTask[]>): Promise<void> {
    return this.#inOrder(async () => {
      const changed = await find();
      if (changed.length === 0) return;

      await this.#store.save();
      for (const task of changed) this.#announce(task.id);
    });
  }

  /** Between two reads, so that a status read before this one is never taken for a newer one. */
  #setStatus(task: StoredTask, to: string, from?: readonly string[]): Promise<void> {
    return this.#inOrder(() => this.#tagged.setStatus(task, to, from));
  }

  #inOrder(work: () => Promise<void>): Promise<void> {
    this.#checks = this.#checks
      .then(work)
      .catch((error: unknown) => log.warn('could not look at job tasks', safeException(error)));
    return this.#checks;
  }

  // ---------- running ----------

  /** Starts the task that waits longest, if no job is working. */
  async tick(): Promise<void> {
    if (this.#isShutDown || this.#isTicking || !this.#dependencies.isLogseqOpen()) return;

    this.#isTicking = true;

    try {
      await this.#startNext();
    } catch (error) {
      log.warn('could not start a job task', safeException(error));
    } finally {
      this.#isTicking = false;
    }
  }

  async #startNext(): Promise<void> {
    if (!(await this.#firstWaiting())) return;
    // They share the user's plan and this computer.
    if (await this.#isBusy()) return;

    await this.#dependencies.ensureGraph();
    const candidate = await this.#firstWaiting();
    if (!candidate) return;

    // Logseq may not have reported the last change yet.
    await this.#check(() => this.#tagged.look([candidate.id]));
    const task = await this.#firstWaiting();
    if (task && !(await this.#isBusy())) await this.#begin(task);
  }

  async #isBusy(): Promise<boolean> {
    return (await this.isWorking()) || (await this.#dependencies.scheduled.isWorking());
  }

  async #firstWaiting(): Promise<StoredTask | undefined> {
    const waiting = (await this.#store.of(this.#dependencies.graph())).filter(
      ({ queuedAt, runs }) => queuedAt !== null && !isRunning(runs[0]),
    );
    return waiting.toSorted((first, second) => (first.queuedAt ?? 0) - (second.queuedAt ?? 0))[0];
  }

  /** The place in the queue is given up before anything starts, so a restart never runs a task twice. */
  async #begin(stored: StoredTask): Promise<void> {
    const task = stored;
    const { maxPerDay } = await this.#dependencies.settings.rules();
    // The user took it out of the queue meanwhile, or the Orchestrator stops.
    if (task.queuedAt === null || this.#isShutDown) return;

    const day = this.#today();
    const runs = task.today?.day === day ? task.today.runs : 0;
    const now = this.#now();
    task.queuedAt = null;

    if (maxPerDay !== 'unlimited' && runs >= maxPerDay) {
      const run: JobRun = { id: randomUUID(), startedAt: now, state: 'skipped' };
      this.#keepRun(task, run);
      return this.#end(task, run, { state: 'skipped', status: JOB_STATUS.ready, note: JOB_NOTE.limit });
    }

    const run: JobRun = { id: randomUUID(), startedAt: now, state: 'working' };
    task.today = { day, runs: runs + 1 };
    this.#keepRun(task, run);
    await this.#changed(task);
    void this.#work(task, run).catch((error: unknown) =>
      log.error('could not save the run of a job task', safeException(error)),
    );
  }

  async #work(task: StoredTask, run: JobRun): Promise<void> {
    const outcome = await this.#runner.run({
      ...{ uuid: task.id, graph: task.graph, run, isStopped: () => this.#stopped.has(run.id) },
      onCard: (card, chatId) => this.#cardChanged({ task, run }, card, chatId),
    });
    const isStopped = this.#stopped.delete(run.id);
    if (this.#cards.delete(run.id)) this.#announceCard(false);

    await this.#end(task, run, isStopped ? { state: 'stopped', status: JOB_STATUS.ready } : outcome);
    void this.tick();
  }

  async #end(stored: StoredTask, run: JobRun, { status, ...outcome }: TaskRunOutcome): Promise<void> {
    const task = stored;
    Object.assign(run, outcome, { endedAt: this.#now() });
    if (this.#dependencies.graph() !== task.graph) task.isInterrupted = true;

    await this.#setStatus(task, status, [JOB_STATUS.working, JOB_STATUS.forUser]);
    await this.#store.trim(task.graph);
    await this.#changed(task);
  }

  /** The task is in review while a card waits for the user, and in progress again after it. */
  #cardChanged(
    { task, run: record }: { task: StoredTask; run: JobRun },
    card: ApprovalView | undefined,
    chatId: string,
  ): void {
    const run = record;
    if (card) this.#cards.set(run.id, { task, chatId, card, since: this.#now() });
    else this.#cards.delete(run.id);

    run.state = card ? 'waiting' : 'working';
    this.#announceCard(card !== undefined);
    const [from, to] = card ? [JOB_STATUS.working, JOB_STATUS.forUser] : [JOB_STATUS.forUser, JOB_STATUS.working];
    void this.#setStatus(task, to, [from])
      .then(() => this.#changed(task))
      .catch((error: unknown) => log.warn('could not save a job task', safeException(error)));
  }

  /** A run puts its task back when it ends. One that only waits its turn has none. */
  async #stopByUser(task: StoredTask): Promise<void> {
    this.#stopRun(task);
    if (isRunning(task.runs[0])) return;

    await this.#setStatus(task, JOB_STATUS.ready, [JOB_STATUS.working]);
    await this.#changed(task);
  }

  #stopRun(stored: StoredTask): void {
    const task = stored;
    task.queuedAt = null;
    const [run] = task.runs;
    if (!isRunning(run)) return;

    this.#stopped.add(run.id);
    if (run.chatId) this.#dependencies.turns.cancel(run.chatId);
  }

  // ---------- state ----------

  #keepRun(task: StoredTask, run: JobRun): void {
    forgetRunChats(this.#dependencies, addTaskRun(task, run));
  }

  async #changed({ id }: StoredTask): Promise<void> {
    await this.#store.save();
    this.#announce(id);
  }

  #announce(id: string): void {
    this.#dependencies.turns.eventLog(INBOX_CHAT_ID).append(ORCHESTRATOR_EVENT.jobsChanged, { id });
  }

  #announceCard(isWaiting: boolean): void {
    const state = isWaiting ? 'waiting' : 'working';
    this.#dependencies.turns.eventLog(INBOX_CHAT_ID).append(ORCHESTRATOR_EVENT.inboxChanged, { state });
  }

  #now(): number {
    return this.#dependencies.now?.() ?? Date.now();
  }

  #today(): number {
    const date = new Date(this.#now());
    return toJournalDay({ year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() });
  }
}

import { MS_PER_SECOND } from '../../../../core/src/shared/units.ts';
import { randomUUID } from 'node:crypto';
import { ORCHESTRATOR_EVENT } from '../../../../core/src/contracts/orchestrator-events.ts';
import { INBOX_CHAT_ID } from '../../../../core/src/contracts/fixed-chats.ts';
import type { Job as InboxJob } from '../../../../core/src/contracts/inbox-jobs.ts';
import { JOB_LIMIT } from '../../../../core/src/contracts/scheduled-jobs.ts';
import type {
  ConditionTrial,
  JobAction,
  JobList,
  JobRun,
  JobSettings,
} from '../../../../core/src/contracts/scheduled-jobs.ts';
import type { GNode } from '../../../../core/src/graph/graph-entities.ts';
import { JOB_PROBLEM } from '../../../../core/src/jobs/job-constants.ts';
import { nextRunTime } from '../../../../core/src/jobs/job-schedule.ts';
import { ConditionError } from '../../../../core/src/jobs/condition/index.ts';
import { parseTriggerRule } from '../../../../core/src/jobs/trigger-rule.ts';
import { JobSettingsError } from '../../../../core/src/jobs/job-settings.ts';
import { toJournalDay } from '../../../../core/src/shared/journal-day.ts';
import { log } from '../../observability/orchestrator-logger/index.ts';
import { safeException } from '../../observability/orchestrator-logger/graph-exception.ts';
import { oneLine } from '../../tools/graph-write-text.ts';
import { forgetRunChats } from './forget-run-chats.ts';
import { JobRunner } from './job-run.ts';
import { checkedSettings } from './job-settings-check.ts';
import { addRun, forPanel, isRunning, JobStore } from './job-store.ts';
import { JobTasks, taskChange } from './job-tasks.ts';
import { canTrigger, knownNotes } from './job-triggers.ts';
import { NoteTriggers } from './note-triggers.ts';
import { skipReason } from './skip-reason.ts';
import { ASK_AGAIN_MS, JOB_ERROR, JOB_NOTE, MAX_FAILURES, TICK_MS, TRIAL_EXAMPLES } from './jobs-constants.ts';
import type { JobDependencies, StoredJob, WaitingCard } from './types.ts';

export type { JobDependencies } from './types.ts';
export { jobPrompt } from './jobs-constants.ts';

/** A run the user asked for with the button. */
type Asked = { id: string; note: string | undefined };

/**
 * Jobs that start by themselves: at a time, again and again, or when a note changes. They run in this process,
 * one at a time, while Logseq is open with their graph. The next time is saved before a run begins, so a restart
 * in between never runs a job twice.
 */
export class Jobs {
  readonly #dependencies: JobDependencies;
  readonly #store: JobStore;
  readonly #tasks: JobTasks;
  readonly #runner: JobRunner;
  readonly #triggers: NoteTriggers;
  readonly #asked: Asked[] = [];
  readonly #cards = new Map<string, WaitingCard>();
  /** Reads of the graph, one after another, so that a note reported twice is seen once. */
  #checks: Promise<void> = Promise.resolve();
  #timer: NodeJS.Timeout | undefined;
  #isTicking = false;
  /** A run that ends after `stop` must not start the next one. */
  #isShutDown = false;
  readonly #conditionChecked = new WeakMap<StoredJob, number>();
  readonly #nextRunCheck = new WeakMap<StoredJob, number>();
  #lastDefaultTick = 0;

  constructor(dependencies: JobDependencies) {
    this.#dependencies = dependencies;
    this.#store = new JobStore(dependencies.file);
    this.#tasks = new JobTasks(dependencies.writes, () => dependencies.writable);
    this.#runner = new JobRunner(dependencies);
    this.#triggers = new NoteTriggers(dependencies, { now: () => this.#now(), today: () => this.#today() });
  }

  start(): void {
    this.#isShutDown = false;
    this.#timer ??= setInterval(() => void this.tick(true), MS_PER_SECOND);
    this.#timer.unref();
  }

  stop(): void {
    this.#isShutDown = true;
    clearInterval(this.#timer);
    this.#timer = undefined;
  }

  // ---------- what the panel asks ----------

  /** The jobs of the open graph. */
  async list(): Promise<JobList> {
    const graph = this.#dependencies.graph();
    const jobs = (await this.#store.all()).filter((job) => job.graph === graph);
    return {
      jobs: jobs.map(forPanel),
      watchesNotes: jobs.some((job) => job.task !== undefined || job.start.on === 'change'),
    };
  }

  async create(value: unknown): Promise<string> {
    await this.#dependencies.ensureGraph();
    const graph = this.#dependencies.graph();
    if (graph === null) throw new JobSettingsError(JOB_ERROR.noGraph);

    const jobs = await this.#store.all();
    if (jobs.length >= JOB_LIMIT.jobs) throw new JobSettingsError(JOB_ERROR.tooMany);

    const settings = await checkedSettings(value, this.#dependencies);
    const createdAt = this.#now();
    const job: StoredJob = {
      ...settings,
      ...{ id: randomUUID(), createdAt, graph, state: 'on', nextRunAt: null, runs: [] },
      ...{ known: [], pending: [], failures: 0 },
    };
    await this.#arm(job);
    jobs.push(job);
    await this.#changed(job);
    return job.id;
  }

  /** Editing the prompt must not reschedule a job or require its model to be online. */
  async editPrompt(id: string, value: unknown): Promise<void> {
    const job = await this.#require(id);

    if (typeof value !== 'string' || !value.trim() || value.trim().length > JOB_LIMIT.instructionChars) {
      throw new JobSettingsError(JOB_PROBLEM.instructions);
    }

    job.instructions = value.trim();
    await this.#changed(job);
  }

  async update(id: string, value: unknown): Promise<void> {
    const job = await this.#require(id);
    const settings = await checkedSettings(value, this.#dependencies);
    const isNewStart = JSON.stringify(settings.start) !== JSON.stringify(job.start);
    const before: JobSettings = { ...job };
    Object.assign(job, settings, { checkEverySeconds: settings.checkEverySeconds });

    try {
      if (isNewStart && job.state !== 'paused') await this.#arm(job);
    } catch (error) {
      Object.assign(job, before);
      throw error;
    }

    if (before.checkEverySeconds !== job.checkEverySeconds) {
      this.#conditionChecked.delete(job);
      this.#nextRunCheck.delete(job);
    }
    await this.#changed(job);
  }

  /** Its task stays in Logseq with the earlier answers, and so do the chats. */
  async remove(id: string): Promise<void> {
    const job = await this.#require(id);
    this.#stopRun(job);
    const jobs = await this.#store.all();
    jobs.splice(jobs.indexOf(job), 1);
    await this.#store.save();
    this.#announce(job);
    await this.#tasks.close(job);
  }

  /** `note` is the page to try a job on that otherwise starts from a note. */
  async act(id: string, action: JobAction, note?: string): Promise<void> {
    const job = await this.#require(id);

    if (action === 'run') return this.#runNow(job, note);
    if (action === 'stop') return this.#stopRun(job);
    if (action === 'pause') this.#pause(job);
    else await this.#resume(job);

    return this.#changed(job);
  }

  /** Whether a job is worked on now. */
  async isWorking(): Promise<boolean> {
    return (await this.#store.all()).some(({ runs }) => runs[0]?.state === 'working');
  }

  /** The tasks in Logseq that stand for these jobs. */
  async taskIds(): Promise<ReadonlySet<string>> {
    return new Set((await this.#store.all()).flatMap(({ task }) => task ?? []));
  }

  /** Cards of runs that wait for the user, as the Inbox shows them. */
  inbox(): InboxJob[] {
    const graph = this.#dependencies.graph();
    return [...this.#cards.values()]
      .filter(({ job }) => job.graph === graph)
      .map(({ runId, job, chatId, card, since }) => ({
        ...{ id: runId, key: runId, block: job.task ?? '', page: '', text: job.name, comment: false, context: [] },
        ...{ flow: 'reply', state: 'working', createdAt: since, updatedAt: since, chatId, card },
      }));
  }

  // ---------- what Logseq reports ----------

  /** Notes that changed, by id only. What they say is read here. */
  notesChanged(uuids: readonly string[]): Promise<void> {
    this.#checks = this.#checks
      .then(() => this.#check(uuids.map((uuid) => uuid.toLowerCase())))
      .catch((error: unknown) => log.warn('could not check notes for jobs', safeException(error)));
    return this.#checks;
  }

  async #check(uuids: readonly string[]): Promise<void> {
    const graph = this.#dependencies.graph();
    const jobs = (await this.#store.all()).filter((job) => job.graph === graph);
    const watching = jobs.filter((job) => job.state === 'on' && job.start.on === 'change');
    const withTask = jobs.filter((job) => job.task !== undefined && uuids.includes(job.task));
    if (uuids.length === 0 || (watching.length === 0 && withTask.length === 0)) return;

    await this.#dependencies.ensureGraph();
    if (this.#dependencies.graph() !== graph) return;

    const nodes = await this.#dependencies.reader.byUuids(uuids);
    for (const job of withTask) await this.#followTask(job, nodes);

    const changed = nodes.filter(canTrigger);
    for (const job of watching) await this.#seen(job, await this.#triggers.changed(job, changed));
  }

  /** Asks conditions with the clock in them again. After a change they wait for their time, not for another change. */
  async #askLater(): Promise<void> {
    const now = this.#now();
    const graph = this.#dependencies.graph();
    const jobs = (await this.#store.all()).filter((job) => {
      if (job.graph !== graph || job.state !== 'on' || !job.watched?.length) return false;
      const interval = job.checkEverySeconds ? job.checkEverySeconds * MS_PER_SECOND : ASK_AGAIN_MS;
      return now - (this.#conditionChecked.get(job) ?? job.createdAt) >= interval;
    });
    if (jobs.length === 0) return;

    await this.#dependencies.ensureGraph();
    if (this.#dependencies.graph() !== graph) return;

    for (const job of jobs) {
      this.#conditionChecked.set(job, now);
      const before = job.nextRunAt;
      await this.#seen(job, await this.#triggers.later(job));
      // A clock check already found a match. Wait for settling, not a second full check interval.
      if (job.checkEverySeconds && job.nextRunAt !== null && job.nextRunAt !== before) {
        this.#nextRunCheck.set(job, job.nextRunAt);
      }
    }
  }

  async #seen(job: StoredJob, { isChanged, problem }: Awaited<ReturnType<NoteTriggers['later']>>): Promise<void> {
    if (problem !== undefined) this.#pause(job, problem);
    if (isChanged) await this.#changed(job);
  }

  /** Tries a condition on a page before the job is saved. Nothing starts, and only the user sees the answer. */
  async tryCondition(value: unknown, pageId: string): Promise<ConditionTrial> {
    const rule = parseTriggerRule(value);
    if (rule?.on !== 'code') throw new JobSettingsError(JOB_PROBLEM.start);

    await this.#dependencies.ensureGraph();
    const [page] = await this.#dependencies.reader.byUuids([pageId]);
    if (!page) throw new JobSettingsError(JOB_NOTE.gone);

    const { checked, fits } = await this.#triggers.matches(rule, page).catch((error: Error) => {
      throw error instanceof ConditionError ? new JobSettingsError(error.message) : error;
    });
    return { checked, count: fits.length, examples: fits.slice(0, TRIAL_EXAMPLES).map(({ title }) => oneLine(title)) };
  }

  /** The user's own changes to the job's task. False when it may not run now. */
  async #followTask(stored: StoredJob, nodes: readonly GNode[]): Promise<boolean> {
    const job = stored;
    const node = nodes.find(({ uuid }) => uuid?.toLowerCase() === job.task);
    const change = taskChange(job, node, this.#now());
    if (!change) return true;

    if (change.kind === 'move') job.nextRunAt = change.to;
    else if (change.kind === 'resume') await this.#resume(job);
    else this.#pause(job, change.kind === 'gone' ? JOB_NOTE.taskGone : JOB_NOTE.pausedInLogseq);

    if (change.kind === 'gone') {
      delete job.task;
      delete job.shown;
      await this.#store.save();
      this.#announce(job);
    } else await this.#changed(job);

    return false;
  }

  // ---------- running ----------

  /** Starts the next job that is due, if none is working. */
  async tick(fromTimer = false): Promise<void> {
    if (this.#isShutDown || this.#isTicking || !this.#dependencies.isLogseqOpen()) return;

    this.#isTicking = true;

    try {
      this.#checks = this.#checks
        .then(() => this.#askLater())
        .catch((error: unknown) => log.warn('could not ask the conditions of jobs', safeException(error)));
      await this.#checks;
      const now = this.#now();
      const checkDefaults = !fromTimer || now - this.#lastDefaultTick >= TICK_MS;
      if (checkDefaults) this.#lastDefaultTick = now;
      await this.#startNext(checkDefaults);
    } catch (error) {
      log.warn('could not start a job', safeException(error));
    } finally {
      this.#isTicking = false;
    }
  }

  /** Check each job on its own clock. A due job stays ready while another run owns the worker. */
  #due(job: StoredJob, checkDefaults: boolean): boolean {
    if (job.state !== 'on' || isRunning(job.runs[0])) return false;
    const now = this.#now();
    if (!job.checkEverySeconds) return checkDefaults && job.nextRunAt !== null && job.nextRunAt <= now;

    const interval = job.checkEverySeconds * MS_PER_SECOND;
    if (now < (this.#nextRunCheck.get(job) ?? job.createdAt + interval)) return false;
    if (job.nextRunAt !== null && job.nextRunAt <= now) return true;

    this.#nextRunCheck.set(job, now + interval);
    return false;
  }

  async #startNext(checkDefaults: boolean): Promise<void> {
    const jobs = await this.#store.all();
    const graphAtCheck = this.#dependencies.graph();
    const ready = jobs.filter((job) => job.graph === graphAtCheck && this.#due(job, checkDefaults));
    if (this.#asked.length === 0 && !ready.length) return;
    // One at a time: they share the user's plan and this computer. A run that waits for a card makes room.
    if ((await this.isWorking()) || (await this.#dependencies.isOtherWorking?.())) return;

    await this.#dependencies.ensureGraph();
    if (this.#isShutDown) return;

    const graph = this.#dependencies.graph();
    const asked = this.#asked.shift();
    const wanted = asked && jobs.find((job) => job.id === asked.id && job.graph === graph && !isRunning(job.runs[0]));
    if (wanted) return this.#begin(wanted, asked.note);

    const open = ready.filter((job) => job.graph === graph && jobs.includes(job));
    await this.#startFirst(open.filter((job) => this.#due(job, checkDefaults)));
  }

  async #startFirst(due: readonly StoredJob[]): Promise<void> {
    const [job] = due.toSorted((first, second) => (first.nextRunAt ?? 0) - (second.nextRunAt ?? 0));
    if (job && (await this.#mayRun(job))) await this.#startDue(job);
  }

  /** Logseq may not have reported a change to the task, so it is looked at once more. */
  async #mayRun(job: StoredJob): Promise<boolean> {
    if (!job.task) return true;

    return this.#followTask(job, await this.#dependencies.reader.byUuids([job.task]));
  }

  async #startDue(stored: StoredJob): Promise<void> {
    const job = stored;
    const now = this.#now();
    const due = job.nextRunAt ?? now;
    const today = this.#today();
    const reason = await skipReason(job, { due, now, today, reader: this.#dependencies.reader });
    if (this.#isShutDown) return;

    // Claimed before anything starts.
    const note = job.pending.shift();
    if (job.checkEverySeconds) {
      this.#nextRunCheck.set(job, job.pending.length ? now : now + job.checkEverySeconds * MS_PER_SECOND);
    }
    job.nextRunAt = job.pending.length > 0 ? now : nextRunTime(job.start, now, job.createdAt);

    if (reason === null) return this.#begin(job, note);

    job.pending = [];
    if (job.start.on === 'change') job.nextRunAt = null;

    const skipped: JobRun = { id: randomUUID(), startedAt: now, endedAt: now, state: 'skipped', note: reason };
    forgetRunChats(this.#dependencies, addRun(job, skipped));
    this.#finishOnce(job);
    return this.#changed(job);
  }

  async #begin(stored: StoredJob, note: string | undefined): Promise<void> {
    const job = stored;
    const today = this.#today();
    const run: JobRun = { id: randomUUID(), startedAt: this.#now(), state: 'working' };
    const runs = job.today?.day === today ? job.today.runs : 0;
    job.today = { day: today, runs: runs + 1 };
    forgetRunChats(this.#dependencies, addRun(job, run));
    await this.#changed(job);
    void this.#work(job, run, note).catch((error: unknown) =>
      log.error('could not save the run of a job', safeException(error)),
    );
  }

  async #work(stored: StoredJob, target: JobRun, note: string | undefined): Promise<void> {
    const [job, run] = [stored, target];
    const outcome = await this.#runner.run({
      ...{ job, run, note, today: this.#today() },
      onCard: (card, chatId) => {
        if (card) this.#cards.set(run.id, { runId: run.id, job, chatId, card, since: this.#now() });
        else this.#cards.delete(run.id);

        run.state = card ? 'waiting' : 'working';
        this.#announceCard(card !== undefined);
        void this.#changed(job).catch((error: unknown) => log.warn('could not save a job', safeException(error)));
      },
    });
    const isStopped = this.#stopped.delete(run.id);
    if (this.#cards.delete(run.id)) this.#announceCard(false);

    Object.assign(run, isStopped ? { state: 'stopped' } : outcome, { endedAt: this.#now() });
    this.#countFailures(job, run);
    this.#finishOnce(job);
    if (run.state === 'done' || run.state === 'nothing') job.lastEndedAt = run.endedAt;

    await this.#changed(job);
    void this.tick();
  }

  #countFailures(stored: StoredJob, { state }: JobRun): void {
    const job = stored;

    if (state !== 'failed') {
      job.failures = 0;
      return;
    }

    job.failures += 1;
    if (job.failures >= MAX_FAILURES && job.state === 'on') this.#pause(job, JOB_NOTE.failing);
  }

  #finishOnce(stored: StoredJob): void {
    const job = stored;
    if (job.start.on === 'once' && job.state === 'on' && job.nextRunAt === null) job.state = 'finished';
  }

  readonly #stopped = new Set<string>();

  #stopRun({ runs, id }: StoredJob): void {
    const [run] = runs;
    const waiting = this.#asked.findIndex((asked) => asked.id === id);
    if (waiting !== -1) this.#asked.splice(waiting, 1);
    if (!isRunning(run)) return;

    this.#stopped.add(run.id);
    if (run.chatId) this.#dependencies.turns.cancel(run.chatId);
  }

  async #runNow(job: StoredJob, note: string | undefined): Promise<void> {
    if (!this.#dependencies.isLogseqOpen()) throw new JobSettingsError(JOB_ERROR.closed);
    if (isRunning(job.runs[0])) throw new JobSettingsError(JOB_ERROR.running);
    if (job.start.on === 'change' && note === undefined) throw new JobSettingsError(JOB_ERROR.noNote);

    if (!this.#asked.some(({ id }) => id === job.id)) this.#asked.push({ id: job.id, note });

    await this.tick();
  }

  // ---------- state ----------

  /** Sets the next time, or remembers which notes the trigger holds for already. */
  async #arm(stored: StoredJob): Promise<void> {
    const job = stored;
    const { start } = job;
    const nextRunAt = nextRunTime(start, this.#now(), job.createdAt);
    if (start.on === 'once' && nextRunAt === null) throw new JobSettingsError(JOB_PROBLEM.past);

    const known = start.on === 'change' ? await knownNotes(start.rule, this.#dependencies.reader, this.#today()) : [];
    this.#nextRunCheck.set(job, this.#now() + (job.checkEverySeconds ?? 0) * MS_PER_SECOND);
    this.#conditionChecked.set(job, this.#now());
    Object.assign(job, { known, nextRunAt, pending: [], watched: [], state: 'on', note: undefined });
  }

  #pause(stored: StoredJob, note?: string): void {
    Object.assign(stored, { state: 'paused', nextRunAt: null, pending: [], watched: [], note });
  }

  async #resume(stored: StoredJob): Promise<void> {
    const job = stored;
    job.failures = 0;
    await this.#arm(job);
  }

  async #require(id: string): Promise<StoredJob> {
    const job = await this.#store.get(id);
    if (!job) throw new JobSettingsError(JOB_ERROR.unknown);

    await this.#dependencies.ensureGraph();
    if (job.graph !== this.#dependencies.graph()) throw new JobSettingsError(JOB_ERROR.otherGraph);

    return job;
  }

  async #changed(job: StoredJob): Promise<void> {
    await this.#store.save();
    this.#announce(job);
    const { task } = job;
    await this.#tasks.show(job);
    // A new task's id has to survive a restart, or the job would get a second one.
    if (job.task !== task || job.task !== undefined) await this.#store.save();
  }

  #announce({ id }: StoredJob): void {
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

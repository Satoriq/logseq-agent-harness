import { chainOf } from '../../../../core/src/graph/graph-entities.ts';
import type { GNode } from '../../../../core/src/graph/graph-entities.ts';
import { ConditionError } from '../../../../core/src/jobs/condition/index.ts';
import type { CodeRule, SimpleRule } from '../../../../core/src/jobs/trigger-rule.ts';
import { conditionChanged, conditionLater, conditionMatches } from './condition-watch.ts';
import type { ConditionMoment, ReportedNote } from './condition-watch.ts';
import { settleTime, startingNote, stillWaiting } from './job-triggers.ts';
import { JOB_NOTE, MAX_PENDING_NOTES } from './jobs-constants.ts';
import type { JobDependencies, StoredJob } from './types.ts';

type Clock = { now: () => number; today: () => number };
/** What a look at the notes changed about a job. `problem` is a condition that cannot be used. */
type Seen = { isChanged: boolean; problem?: string };

/** Compares changed notes with what a job waits for, and puts those that start it in its queue. */
export class NoteTriggers {
  readonly #dependencies: Pick<JobDependencies, 'reader' | 'actions' | 'aiTag'>;
  readonly #clock: Clock;

  constructor(dependencies: Pick<JobDependencies, 'reader' | 'actions' | 'aiTag'>, clock: Clock) {
    this.#dependencies = dependencies;
    this.#clock = clock;
  }

  async changed(job: StoredJob, nodes: readonly GNode[]): Promise<Seen> {
    const { start } = job;
    if (start.on !== 'change') return { isChanged: false };

    const { rule } = start;
    if (rule.on !== 'code') return { isChanged: this.#compare(job, rule, nodes) };

    const reported = nodes.map((node): ReportedNote => ({ node, isByUser: !this.#isOwn(node) && !this.#isByAi(node) }));
    return this.#ask(job, (moment) => conditionChanged(job, { rule, reported }, moment));
  }

  /** A condition with the clock in it can become true although nothing changed. */
  async later(job: StoredJob): Promise<Seen> {
    const { start, watched = [] } = job;
    if (start.on !== 'change' || start.rule.on !== 'code' || watched.length === 0) return { isChanged: false };

    const { rule } = start;
    return this.#ask(job, (moment) => conditionLater(job, rule, moment));
  }

  matches(rule: CodeRule, page: GNode): ReturnType<typeof conditionMatches> {
    return conditionMatches(rule, page, this.#moment);
  }

  get #moment(): ConditionMoment {
    return { reader: this.#dependencies.reader, now: this.#clock.now(), today: this.#clock.today() };
  }

  async #ask(job: StoredJob, find: (moment: ConditionMoment) => Promise<string[]>): Promise<Seen> {
    const before = JSON.stringify([job.known, job.watched]);

    try {
      const notes = await find(this.#moment);
      this.#enqueue(job, job.pending, notes);
      return { isChanged: notes.length > 0 || before !== JSON.stringify([job.known, job.watched]) };
    } catch (error) {
      if (error instanceof ConditionError) return { isChanged: true, problem: JOB_NOTE.condition(error.message) };

      throw error;
    }
  }

  /** True when something about the job has to be saved. */
  #compare(job: StoredJob, rule: SimpleRule, nodes: readonly GNode[]): boolean {
    const { known, pending } = job;
    const today = this.#clock.today();
    const notes = nodes.flatMap(
      (node) =>
        startingNote(job, rule, { node, today, isOwnChange: this.#isOwn(node), isByAi: this.#isByAi(node) }) ?? [],
    );
    const waiting = stillWaiting(job, rule, { nodes, today });
    this.#enqueue(job, waiting, notes);
    return notes.length > 0 || waiting.length < pending.length || job.known !== known;
  }

  #enqueue(stored: StoredJob, waiting: readonly string[], notes: readonly string[]): void {
    const job = stored;
    job.pending = [...new Set([...waiting, ...notes])].slice(0, MAX_PENDING_NOTES);
    if (job.pending.length === 0) job.nextRunAt = null;
    else if (notes.length > 0 && job.start.on === 'change') job.nextRunAt = this.#clock.now() + settleTime(job.start);
  }

  /** The AI wrote to this very note a moment ago. */
  #isOwn({ id }: GNode): boolean {
    return this.#dependencies.actions.recentlyWritten?.(id) === true;
  }

  /** The note, or something above it, has the AI's tag. */
  #isByAi(node: GNode): boolean {
    const aiTag = this.#dependencies.aiTag.toLowerCase();
    return [node, ...chainOf(node)].some(({ tags }) => tags.some(({ title }) => title.toLowerCase() === aiTag));
  }
}

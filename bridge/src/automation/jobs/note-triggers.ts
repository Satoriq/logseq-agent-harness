import { hasAiTag } from '../../../../core/src/contracts/ai-tag.ts';
import type { AiTagNames } from '../../../../core/src/contracts/ai-tag.ts';
import { chainOf } from '../../../../core/src/graph/graph-entities.ts';
import type { GNode } from '../../../../core/src/graph/graph-entities.ts';
import { ConditionError } from '../../../../core/src/jobs/condition/index.ts';
import type { CodeRule, SimpleRule } from '../../../../core/src/jobs/trigger-rule.ts';
import { conditionChanged, conditionLater, conditionMatches } from './condition-watch.ts';
import type { ConditionMoment, ReportedNote } from './condition-watch.ts';
import { settleTime, startingNote } from './job-triggers.ts';
import { JOB_NOTE, MAX_PENDING_NOTES } from './jobs-constants.ts';
import type { JobDependencies, StoredJob } from './types.ts';

type Clock = { now: () => number; today: () => number };
/** What a look at the notes changed about a job. `problem` is a condition that cannot be used. */
type Seen = { isChanged: boolean; problem?: string };

type WrittenNote = { node: GNode; isByAi: boolean };

/** The note, or something above it, has the AI's tag. */
function isByAi(node: GNode, names: AiTagNames): boolean {
  return [node, ...chainOf(node)].some(({ tags }) => hasAiTag(tags, names));
}

/** Compares changed notes with what a job waits for, and puts those that start it in its queue. */
export class NoteTriggers {
  readonly #dependencies: Pick<JobDependencies, 'reader' | 'actions' | 'aiTagNames'>;
  readonly #clock: Clock;

  constructor(dependencies: Pick<JobDependencies, 'reader' | 'actions' | 'aiTagNames'>, clock: Clock) {
    this.#dependencies = dependencies;
    this.#clock = clock;
  }

  async changed(job: StoredJob, nodes: readonly GNode[]): Promise<Seen> {
    const { start } = job;
    if (start.on !== 'change') return { isChanged: false };

    const { rule } = start;
    const names = await this.#dependencies.aiTagNames();
    const written = nodes.map((node): WrittenNote => ({ node, isByAi: isByAi(node, names) }));
    if (rule.on !== 'code') return { isChanged: this.#compare(job, rule, written) };

    const reported = written.map((note): ReportedNote => ({
      node: note.node,
      isByUser: !this.#isOwn(note.node) && !note.isByAi,
    }));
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
    const { known } = job;
    const before = JSON.stringify(job.watched);

    try {
      const notes = await find(this.#moment);
      this.#enqueue(job, notes);
      return { isChanged: notes.length > 0 || known !== job.known || before !== JSON.stringify(job.watched) };
    } catch (error) {
      if (error instanceof ConditionError) return { isChanged: true, problem: JOB_NOTE.condition(error.message) };

      throw error;
    }
  }

  /** True when something about the job has to be saved. */
  #compare(job: StoredJob, rule: SimpleRule, written: readonly WrittenNote[]): boolean {
    const { known } = job;
    const today = this.#clock.today();
    const notes = written.flatMap(
      (note) => startingNote(job, rule, { ...note, today, isOwnChange: this.#isOwn(note.node) }) ?? [],
    );
    this.#enqueue(job, notes);
    return notes.length > 0 || job.known !== known;
  }

  #enqueue(stored: StoredJob, notes: readonly string[]): void {
    const job = stored;
    job.pending = [...new Set([...job.pending, ...notes])].slice(0, MAX_PENDING_NOTES);
    if (job.pending.length === 0) job.nextRunAt = null;
    else if (notes.length > 0 && job.start.on === 'change') job.nextRunAt = this.#clock.now() + settleTime(job.start);
  }

  /** The AI wrote to this very note a moment ago. */
  #isOwn({ id }: GNode): boolean {
    return this.#dependencies.actions.recentlyWritten?.(id) === true;
  }
}

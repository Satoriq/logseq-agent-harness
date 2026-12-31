import type { JobClient } from '../transport/orchestrator-client/job-client.ts';
import { log } from '../shared/logger.ts';
import { SettledNotes } from './settled-notes.ts';
import type { SettledNotesOptions } from './settled-notes.ts';
import { taggedTaskIds } from './tagged-task-ids.ts';

/** What the Orchestrator takes at once. */
const MAX_NOTES_PER_REQUEST = 200;

function warnOfFailure(error: unknown): void {
  log.warn('could not report changed notes for jobs', error);
}

export type JobNotesOptions = Pick<SettledNotesOptions<never>, 'editingBlock' | 'quietMs'> & {
  jobs: () => Pick<JobClient, 'list' | 'tasks' | 'notesChanged'> | null;
  /** The blocks with the tag #job now, by id in lower case. Logseq's own answer when left out. */
  taggedIds?: () => Promise<ReadonlySet<string>>;
  /** The Orchestrator reads the notes for a model, so it needs the current privacy lists and the open graph first. */
  syncPrivacy: () => Promise<void>;
};

/**
 * Tells the Orchestrator which notes changed, by id only: tasks with the tag #job, and every note while a job starts
 * from a note. Nothing else is sent.
 */
export class JobNotes {
  readonly #options: JobNotesOptions;
  readonly #notes: SettledNotes<{ uuid: string }>;
  /** A job starts from a note, or has a task of its own. */
  #isWatching = false;
  /** The tagged tasks that the Orchestrator knows, to report one that lost its tag. Null for an Orchestrator without them. */
  #knownTasks: ReadonlySet<string> | null = null;

  constructor(options: JobNotesOptions) {
    this.#options = options;
    this.#notes = new SettledNotes({
      ...options,
      send: (notes) => this.#send(notes.map(({ uuid }) => uuid)),
      onError: warnOfFailure,
    });
  }

  /** Asks the Orchestrator again what it needs. An older one has no jobs, or no tagged tasks. */
  async refresh(): Promise<void> {
    const jobs = this.#options.jobs();
    const [list, tagged] = await Promise.all([jobs?.list().catch(() => null), jobs?.tasks().catch(() => null)]);
    this.#isWatching = list?.watchesNotes === true;
    this.#knownTasks = tagged ? new Set(tagged.tasks.map(({ id }) => id)) : null;
    if (!this.#isNeeded) this.#notes.clear();
  }

  get #isNeeded(): boolean {
    return this.#isWatching || this.#knownTasks !== null;
  }

  /** Another graph is open: ids that wait belong to the one before. */
  async graphChanged(): Promise<void> {
    this.#isWatching = false;
    this.#knownTasks = null;
    this.#notes.clear();
    await this.#options.syncPrivacy().catch(warnOfFailure);
    await this.refresh();
  }

  noteChanged(uuids: readonly string[]): void {
    if (this.#isNeeded) this.#notes.add(uuids.map((uuid) => ({ uuid })));
  }

  stop(): void {
    this.#notes.stop();
  }

  async #send(uuids: readonly string[]): Promise<void> {
    const jobs = this.#options.jobs();
    const tasks = await this.#tasksAmong(uuids);
    const notes = this.#isWatching ? uuids : tasks;
    if (!jobs || notes.length === 0) return;

    await this.#options.syncPrivacy();

    for (let start = 0; start < notes.length; start += MAX_NOTES_PER_REQUEST) {
      const batch = notes.slice(start, start + MAX_NOTES_PER_REQUEST);
      const taskBatch = batch.filter((uuid) => tasks.includes(uuid));
      await jobs.notesChanged(this.#isWatching ? batch : [], taskBatch);
    }
  }

  async #tasksAmong(uuids: readonly string[]): Promise<string[]> {
    const known = this.#knownTasks;
    if (!known) return [];

    const { taggedIds = taggedTaskIds } = this.#options;
    const tagged = await taggedIds();
    return uuids.filter((uuid) => tagged.has(uuid) || known.has(uuid));
  }
}

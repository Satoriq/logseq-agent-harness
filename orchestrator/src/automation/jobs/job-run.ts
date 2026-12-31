import type { ApprovalView } from '../../../../core/src/contracts/approval.ts';
import type { JobRun, JobRunState } from '../../../../core/src/contracts/scheduled-jobs.ts';
import { chainOf, formatDateTime } from '../../../../core/src/graph/graph-entities.ts';
import { describeTrigger } from '../../../../core/src/jobs/trigger-rule.ts';
import type { StartTurnInput } from '../../chats/turn-runner/index.ts';
import { TurnError } from '../../chats/turn-runner/index.ts';
import { log } from '../../observability/orchestrator-logger/index.ts';
import { safeException } from '../../observability/orchestrator-logger/graph-exception.ts';
import { visibleTo } from '../../policy/privacy-policy/index.ts';
import type { Provider } from '../../providers/provider-types.ts';
import { pickModel } from '../../providers/provider-utils.ts';
import { JOB_NOTE, RUN_REASON, runRequest } from './jobs-constants.ts';
import { isNothingNew, runTurn } from './run-turn.ts';
import type { JobDependencies, StoredJob } from './types.ts';

/** One run of a job: the chat, the turn in it, and where the answer goes. */

export type RunOptions = {
  job: StoredJob;
  run: JobRun;
  /** The note that started it. */
  note: string | undefined;
  today: number;
  onCard: (card: ApprovalView | undefined, chatId: string) => void;
};
type Outcome = { state: JobRunState; note?: string };
type Answer = { text: string; provider: Provider };

export class JobRunner {
  readonly #dependencies: JobDependencies;

  constructor(dependencies: JobDependencies) {
    this.#dependencies = dependencies;
  }

  async run(options: RunOptions): Promise<Outcome> {
    try {
      return await this.#run(options);
    } catch (error) {
      log.error('a job failed', safeException(error));
      return { state: 'failed', note: error instanceof TurnError ? error.message : JOB_NOTE.unexpected };
    }
  }

  async #run(options: RunOptions): Promise<Outcome> {
    const { job, run, note, onCard } = options;
    const { turns, store } = this.#dependencies;
    const target = await pickModel(turns.providers(), job.model);
    if (!target) return { state: 'failed', note: JOB_NOTE.noModel };

    const refusal = note === undefined ? null : await this.#refusal(note, target.provider);
    if (refusal) return { state: 'skipped', note: refusal };

    const chat = await store.create(job.name);
    run.chatId = chat.id;
    const request = await this.#request(options, target.provider);
    const { reply, isTooLong } = await runTurn(this.#dependencies, { run, chatId: chat.id, onCard, request });
    // Another graph has other pages with these names, so nothing of this run may go there.
    await this.#dependencies.ensureGraph();
    if (this.#dependencies.graph() !== job.graph) return { state: 'stopped', note: JOB_NOTE.otherGraph };
    if (isTooLong) return { state: 'failed', note: JOB_NOTE.tooLong };
    if (reply === null) return { state: 'failed', note: JOB_NOTE.unfinished(target.provider.label) };
    if (isNothingNew(reply)) return { state: 'nothing' };

    return this.#keep(options, { text: reply, provider: target.provider });
  }

  /** Checked again for each run: the note, its marks or the rules may have changed. */
  async #refusal(uuid: string, provider: Provider): Promise<string | null> {
    const { reader, policy } = this.#dependencies;
    const [node] = await reader.byUuids([uuid]);
    if (!node) return JOB_NOTE.gone;

    const { visibility } = policy.evaluate({ node, chain: chainOf(node) });
    return visibleTo(visibility, provider.locality) ? null : JOB_NOTE.hidden;
  }

  /** Only ids: the Orchestrator reads the notes for this model, through its privacy rules. */
  async #sources({ job, note, today }: RunOptions): Promise<string[]> {
    const { reader } = this.#dependencies;
    const { source } = job;
    const page = source.from === 'page' ? await reader.pageByTitle(source.title) : null;
    const journal = source.from === 'journal' ? await reader.journalByDay(today) : null;
    return [...new Set([note, page?.uuid, journal?.uuid].flatMap((uuid) => (uuid ? [uuid.toLowerCase()] : [])))];
  }

  async #request(options: RunOptions, provider: Provider): Promise<StartTurnInput> {
    const { job, note } = options;
    const { start, permission, allow } = job;
    const isByNote = start.on === 'change' && note !== undefined;
    const reason = isByNote ? RUN_REASON.note(describeTrigger(start.rule)) : RUN_REASON.time;
    return {
      text: runRequest(job.instructions, reason),
      display: job.instructions,
      providerId: provider.id,
      model: job.model.model,
      effort: job.effort,
      contextUuids: await this.#sources(options),
      mode: permission === 'read' ? 'report' : 'job',
      web: job.web && provider.webSearch === true,
      // With `read` there is no tool that changes anything. Without its own rules, the chats' defaults would apply.
      options: { auto: allow },
      ...(job.project ? { project: job.project } : {}),
    };
  }

  /** Nobody read the answer, so it is written as plain words. A local model's answer stays local. */
  async #keep(options: RunOptions, { text, provider }: Answer): Promise<Outcome> {
    const { job, run, note, today } = options;
    if (job.place === 'chat') return { state: 'done' };

    try {
      const { actions, audit } = this.#dependencies;
      const { uuid, title } = await this.#place(job, note, today);
      const { locality } = provider;
      const body = title === undefined ? text : `${title}\n${text}`;
      const added = await actions.postReply({ uuid, text: body, comment: false, locality });
      const [block] = added;
      if (block) run.block = block;

      await audit.record({
        ...{ kind: 'write', tool: 'job_result', outcome: 'applied', locality },
        ...{ chatId: run.chatId ?? 'orchestrator', targetUuids: [uuid, ...added] },
      });
      return { state: 'done' };
    } catch (error) {
      log.warn('could not write the answer of a job', safeException(error));
      return { state: 'done', note: JOB_NOTE.notSaved((error as Error).message) };
    }
  }

  async #place(job: StoredJob, note: string | undefined, today: number): Promise<{ uuid: string; title?: string }> {
    const { reader, writable, now = Date.now } = this.#dependencies;
    if (!writable) throw new Error(JOB_NOTE.noPlace);
    if (job.place === 'note' && note !== undefined) return { uuid: note };

    const journal = job.place === 'journal' ? await reader.journalByDay(today) : null;
    if (journal?.uuid) return { uuid: journal.uuid, title: job.name };
    if (job.task) return { uuid: job.task, title: formatDateTime(now()) };

    throw new Error(JOB_NOTE.noPlace);
  }
}

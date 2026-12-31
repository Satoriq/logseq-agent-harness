import { safeException } from '../../observability/orchestrator-logger/graph-exception.ts';
import { ORCHESTRATOR_EVENT } from '../../../../core/src/contracts/orchestrator-events.ts';
import { hasAiTag } from '../../../../core/src/contracts/ai-tag.ts';
import { INBOX_CHAT_ID } from '../../../../core/src/contracts/fixed-chats.ts';
import { readWithNewProperties } from '../../../../core/src/graph/new-properties.ts';
import { isFollowedPlace } from '../../../../core/src/tools/followed-notes.ts';
import { TurnError } from '../../chats/turn-runner/index.ts';
import type { StartTurnInput } from '../../chats/turn-runner/index.ts';
import { writeFileAtomic } from '../../configuration/orchestrator-configuration/index.ts';
import { chainOf, isPage } from '../../graph/graph-entities/index.ts';
import type { GNode } from '../../graph/graph-entities/index.ts';
import { log } from '../../observability/orchestrator-logger/index.ts';
import { visibleTo } from '../../policy/privacy-policy/index.ts';
import type { Provider } from '../../providers/provider-types.ts';
import type { Locality } from '../../chats/chat-store/index.ts';
import type { WorkerChoice } from '../../configuration/orchestrator-settings/index.ts';
import { mentionsAi, readQuestion } from './mention-question.ts';
import { MentionModel } from './mention-model.ts';
import type { MentionTarget } from './mention-model.ts';
import type { Job, JobState, WorkerDeps } from './types.ts';
import { HTTP_STATUS } from '../../../../core/src/contracts/http-status.ts';
import { finishedReply, followChanges } from '../unattended-turn.ts';
import { loadJobs, replyJob, oneLineText, requestPrompt, changesApplied } from './inbox-job-records.ts';
import type { FoundRef } from './inbox-job-records.ts';

export { mentionsAi, workerPrompt } from './mention-question.ts';
export type { FoundRef } from './inbox-job-records.ts';

export type { Job, JobState, WorkerDeps } from './types.ts';

/**
 * @ai in your notes. The panel reports changed blocks by id; the orchestrator reads them itself and
 * ignores what the AI wrote. Each request gets a normal chat for history, but does not open the
 * panel. The model has read tools only, and its completed answer is written beneath the source
 * note. Jobs are kept solely to deduplicate unchanged notes across graph events and restarts.
 */

const MAX_CHAT_TITLE_CHARS = 60;

/** Carries only pre-direct-reply Inbox items to the panel (same id as the plugin contract). */
export { INBOX_CHAT_ID };

const MAX_JOBS = 300;

/** Do not let a slow model block every other changed note. */
const MAX_RUNNING = 3;

/**
 * Migration-era jobs show in the Inbox, and so does a new @ai job (`flow: 'reply'`) while one of
 * its changes waits for you on a card.
 */
const OPEN: readonly JobState[] = ['backlog', 'queued', 'working', 'draft', 'applying', 'failed'];

const isInboxJob = (job: Job): boolean => job.flow !== 'reply' || job.card !== undefined;

const isOpenInboxJob = (job: Job): boolean => isInboxJob(job) && OPEN.includes(job.state);

const NO_MODEL_NOTE = 'No model is chosen for @ai. Pick one in Settings, then edit the note to ask again.';

const HIDDEN_NOTE_NOTE = 'Your privacy rules hide this note from this model.';

/** A running answer: its job, the chat it happens in and how many changes the user has applied. */
type RunningAnswer = {
  job: Job;
  chatId: string;
  turnId: string;
  provider: Provider;
  changed: number;
};

export class Worker {
  #dependencies: WorkerDeps;
  readonly #model: MentionModel;
  #jobs: Job[] | null = null;
  /** Reads of the graph, one after another, so a block reported twice is only seen once. */
  #checks: Promise<void> = Promise.resolve();
  #running = 0;
  readonly #superseded = new WeakSet<Job>();

  /** An edit can cancel a turn even while the user is still typing the replacement. */
  async checkEdits(uuids: string[]): Promise<void> {
    await this.#checks;
    const ids = new Set(uuids.map((id) => id.toLowerCase()));
    const active = (await this.#allJobs()).filter(
      (job) => job.flow === 'reply' && ids.has(job.block) && (job.state === 'working' || job.state === 'queued'),
    );
    if (!active.length) return;

    const nodes = await this.#dependencies.reader.byUuids(active.map((job) => job.block));

    for (const job of active) {
      const current = nodes.find((node) => node.uuid?.toLowerCase() === job.block);
      if (current?.title !== job.text) await this.#supersede(job);
    }
  }

  async #supersede(job: Job): Promise<void> {
    if (job.state !== 'working' && job.state !== 'queued') return;

    this.#superseded.add(job);
    if (job.chatId) this.#dependencies.turns.cancel(job.chatId);

    await this.#setJobState(job, 'rejected', { note: 'Request edited.', card: undefined });
  }

  constructor(dependencies: WorkerDeps) {
    this.#dependencies = dependencies;
    this.#model = new MentionModel(dependencies);
  }

  async #allJobs(): Promise<Job[]> {
    this.#jobs ??= await loadJobs(this.#dependencies.file);
    return this.#jobs;
  }

  async #saveJobs(job?: Job): Promise<void> {
    const all = await this.#allJobs();

    if (all.length > MAX_JOBS) {
      const extra = all.length - MAX_JOBS;
      const closedJobs = all.filter((savedJob) => !isOpenInboxJob(savedJob)).slice(0, extra);
      this.#jobs = all.filter((savedJob) => !closedJobs.includes(savedJob));
    }

    await writeFileAtomic(this.#dependencies.file, `${JSON.stringify(this.#jobs, null, 2)}\n`);

    // Every @ai job: a card that was answered must also leave the Inbox.
    if (job) {
      this.#dependencies.turns
        .eventLog(INBOX_CHAT_ID)
        .append(ORCHESTRATOR_EVENT.inboxChanged, { state: job.card ? 'waiting' : job.state });
    }
  }

  /** Migration-era Inbox drafts go with the chat that made them. Direct answers stay deduplicated. */
  async forgetChat(chatId: string): Promise<void> {
    const all = await this.#allJobs();
    const remainingJobs = all.filter((job) => job.flow === 'reply' || job.chatId !== chatId);
    if (remainingJobs.length === all.length) return;

    this.#jobs = remainingJobs;
    await this.#saveJobs();
    this.#dependencies.turns.eventLog(INBOX_CHAT_ID).append(ORCHESTRATOR_EVENT.inboxChanged, { state: 'deleted' });
  }

  async #setJobState(job: Job, state: JobState, patch: Partial<Job> = {}): Promise<void> {
    if (this.#superseded.has(job) && state !== 'rejected') return;

    // The note belongs to the state the job is leaving. JSON drops the undefined field when saving.
    Object.assign(job, { note: undefined }, patch, { state, updatedAt: Date.now() });
    await this.#saveJobs(job);
  }

  async inbox(): Promise<Job[]> {
    return (await this.#allJobs()).filter(isOpenInboxJob);
  }

  // ---------- which model ----------

  target(): Promise<MentionTarget | null> {
    return this.#model.target();
  }

  warm(): void {
    this.#model.warm();
  }

  set(raw: unknown): Promise<WorkerChoice | null> {
    return this.#model.set(raw);
  }

  // ---------- finding requests ----------

  /**
   * Blocks the panel saw change. They're only ids: what they say is read here.
   * `found` holds what the panel's note index found for each, also ids only.
   */
  changed(uuids: string[], found: ReadonlyMap<string, FoundRef[]> = new Map()): Promise<void> {
    return this.#checkForRequests(uuids, found);
  }

  /**
   * Kept for older panel clients. A direct @ai answer runs only after a fresh block-change event:
   * opening Logseq must not spend on every old note that happens to contain @ai.
   */
  scan(): Promise<void> {
    return Promise.resolve();
  }

  #checkForRequests(uuids: string[], found: ReadonlyMap<string, FoundRef[]>): Promise<void> {
    const run = async (): Promise<void> => {
      if (uuids.length === 0 || !this.#dependencies.writable || !(await this.target())) return;

      await this.#dependencies.ensureGraph();

      const { reader } = this.#dependencies;

      for (const node of await readWithNewProperties(reader, () => reader.byUuids(uuids))) {
        await this.#add(node, node.uuid ? found.get(node.uuid.toLowerCase()) : undefined);
      }

      this.#scheduleJobs();
    };

    const currentCheck = this.#checks.then(run);
    this.#checks = currentCheck.catch((error) => log.warn('could not check for @ai requests', safeException(error)));
    return this.#checks;
  }

  async #add(node: GNode, found: FoundRef[] | undefined): Promise<void> {
    await this.#supersedeEarlier(node);
    if (!node.uuid || isPage(node) || node.createdFromProperty !== null || !mentionsAi(node.title)) return;

    const chain = chainOf(node);
    // A reply is written without a card, and the AI follows what is written there.
    if (isFollowedPlace(chain)) return;

    if (await this.#isWrittenByAi([node, ...chain])) return;

    const job = replyJob({ node, uuid: node.uuid.toLowerCase(), chain, found: found ?? [] });
    const allJobs = await this.#allJobs();
    if (allJobs.some((savedJob) => savedJob.key === job.key && savedJob.state !== 'rejected')) return;

    allJobs.push(job);
    await this.#saveJobs(job);
  }

  async #supersedeEarlier({ uuid, title }: GNode): Promise<void> {
    const block = uuid?.toLowerCase();

    for (const job of await this.#allJobs()) {
      if (job.flow === 'reply' && job.block === block && job.text !== title) await this.#supersede(job);
    }
  }

  /** What the AI wrote, or anything on a page it wrote, isn't a request: its own words must not start it again. */
  async #isWrittenByAi(nodes: readonly GNode[]): Promise<boolean> {
    const { actions, aiTagNames } = this.#dependencies;
    const names = await aiTagNames();
    return nodes.some(({ tags, id }) => hasAiTag(tags, names) || actions.recentlyWritten?.(id));
  }

  // ---------- answering them ----------

  #scheduleJobs(): void {
    void this.#startQueuedJobs().catch((error) =>
      log.error('Could not load queued @ai requests', safeException(error)),
    );
  }

  async #startQueuedJobs(): Promise<void> {
    for (const job of await this.#allJobs()) {
      if (this.#running >= MAX_RUNNING) return;
      if (job.flow !== 'reply' || job.state !== 'queued') continue;

      this.#running++;
      // At once, or the next look through the list would start it again.
      job.state = 'working';
      void this.#answerJob(job)
        .catch(async (error: unknown) => {
          if (this.#superseded.has(job)) return;

          log.error('@ai request failed', safeException(error));
          await this.#setJobState(job, 'failed', {
            note: error instanceof TurnError ? error.message : 'Something went wrong. See the orchestrator log.',
          });
        })
        .finally(() => {
          this.#running--;
          this.#scheduleJobs();
        })
        .catch((error) => log.error('Could not save a failed @ai request', safeException(error)));
    }
  }

  /** Why this model may not read the note, checked again now in case the note or the model changed. */
  async #refusal(job: Job, provider: Provider): Promise<string | null> {
    const node = (await this.#dependencies.reader.byUuids([job.block]))[0];
    if (!node) return 'The note is gone.';

    const { visibility } = this.#dependencies.policy.evaluate({ node, chain: chainOf(node) });
    if (visibility === 'hidden') return 'Your privacy rules hide this note from every model.';

    if (!visibleTo(visibility, provider.locality)) {
      return `This note is private, and ${provider.label} is a cloud model. Pick a local model for @ai in Settings, then edit the note to ask again.`;
    }

    return null;
  }

  async #answerJob(job: Job): Promise<void> {
    const target = await this.target();
    if (!target) return this.#setJobState(job, 'failed', { note: NO_MODEL_NOTE });

    const { provider } = target;
    await this.#dependencies.ensureGraph();
    const refusal = await this.#refusal(job, provider);
    if (refusal) return this.#setJobState(job, 'failed', { note: refusal });

    const note =
      provider.id === 'codex' || provider.id === 'claude'
        ? await readQuestion(this.#dependencies, job, provider.locality)
        : await this.#dependencies.read(job.block, provider.locality);
    if (note.sentUuids.length === 0) return this.#setJobState(job, 'failed', { note: HIDDEN_NOTE_NOTE });

    if (this.#superseded.has(job)) return;

    const chat = await this.#dependencies.store.create(oneLineText(job).slice(0, MAX_CHAT_TITLE_CHARS));
    await this.#setJobState(job, 'working', { chatId: chat.id });
    const request = await this.#turnRequest(job, target, note.text);
    if (this.#superseded.has(job)) return;

    const changes = followChanges(this.#dependencies, chat.id, (card) => this.#updateCard(job, chat.id, card));

    try {
      const { turnId, done } = await this.#dependencies.turns.start(chat.id, request);

      if (this.#superseded.has(job)) {
        this.#dependencies.turns.cancel(chat.id);
        await done;
        return;
      }

      await this.#dependencies.audit.record({
        kind: 'tool',
        chatId: chat.id,
        turnId,
        tool: 'worker',
        locality: provider.locality,
        sentUuids: note.sentUuids,
        hiddenCount: note.hiddenCount,
      });
      await done;
      if (this.#superseded.has(job)) return;

      return await this.#finishJob({ job, chatId: chat.id, turnId, provider, changed: changes.applied() });
    } finally {
      changes.stop();
    }
  }

  /** A rule can show a note and still hide its page; then the model isn't told where the note is. */
  async #pageTitleFor(job: Job, locality: Locality): Promise<string> {
    const { reader, policy } = this.#dependencies;
    const [node] = await reader.byUuids([job.block]);
    const page = node && chainOf(node).at(-1);
    if (!page) return '';

    const { visibility } = policy.evaluate({ node: page, chain: chainOf(page) });
    return visibleTo(visibility, locality) ? page.title : '';
  }

  async #turnRequest(
    job: Job,
    { provider, model, effort = 'auto', fast }: MentionTarget,
    noteText: string,
  ): Promise<StartTurnInput> {
    const { settings } = this.#dependencies;

    if (provider.id === 'codex' || provider.id === 'claude') {
      return {
        text: noteText,
        providerId: provider.id,
        model,
        effort,
        contextUuids: [],
        mode: 'worker',
        web: false,
        ...(fast ? { options: { fast: true } } : {}),
      };
    }

    const web = provider.webSearch === true && (await settings.workerWeb());
    return {
      text: requestPrompt(await this.#pageTitleFor(job, provider.locality), noteText),
      display: `${job.page ? `On "${job.page}": ` : ''}${oneLineText(job)}`,
      providerId: provider.id,
      model,
      effort,
      contextUuids: job.context,
      mode: 'worker',
      web,
      options: { auto: await settings.workerAuto() },
      ...(job.found ? { retrieved: job.found } : {}),
    };
  }

  #updateCard(job: Job, chatId: string, card: Job['card']): void {
    void this.#setJobState(job, 'working', { card, chatId }).catch((error) =>
      log.error('Could not save an @ai approval card', safeException(error)),
    );
  }

  /**
   * A completed answer is written directly under its source note. When the request changed
   * notes, a reply that can't be written (the note itself was deleted, say) doesn't undo that.
   */
  async #finishJob({ job, chatId, turnId, provider, changed }: RunningAnswer): Promise<void> {
    Object.assign(job, { card: undefined });
    const reply = await finishedReply(this.#dependencies.store, chatId, turnId);

    if (reply === null) {
      return changed > 0
        ? this.#setJobState(job, 'applied', {
            note: `${changesApplied(changed)}; ${provider.label} didn't finish its reply. Open the chat to see why.`,
          })
        : this.#setJobState(job, 'failed', {
            note: `${provider.label} didn't finish this. Open the chat to see why, then edit the note to ask again.`,
          });
    }

    try {
      await this.#writeReply(job, { text: reply, chatId });
    } catch (error) {
      const reason = (error as Error).message;
      if (changed === 0) return this.#setJobState(job, 'failed', { note: `Not saved: ${reason}` });

      return this.#setJobState(job, 'applied', {
        note: `${changesApplied(changed)}; the reply wasn't written: ${reason}`,
      });
    }
  }

  async #writeReply(job: Job, { text, chatId }: { text: string; chatId: string }): Promise<void> {
    const { block, comment } = job;
    const locality = await this.#replyLocality(chatId);

    if (job.flow === 'reply') {
      const [current] = await this.#dependencies.reader.byUuids([block]);
      if (this.#superseded.has(job)) return;
      if (current?.title !== job.text) return this.#supersede(job);
    }

    const createdBlockUuids = await this.#dependencies.actions.postReply({ uuid: block, text, comment, locality });
    await this.#setJobState(job, 'applied');
    await this.#auditReply({ chatId, outcome: 'applied', targetUuids: [job.block, ...createdBlockUuids] });
  }

  /** Where the model that answered in this chat ran. A chat that can't tell counts as local, the private one. */
  async #replyLocality(chatId: string): Promise<Locality> {
    const messages = await this.#dependencies.store.messages(chatId).catch(() => []);
    return messages.findLast((message) => message.role === 'assistant')?.meta?.locality ?? 'local';
  }

  async #auditReply(reply: { chatId: string; outcome: string; targetUuids: string[] }): Promise<void> {
    await this.#dependencies.audit.record({ kind: 'write', tool: 'worker_reply', ...reply });
  }

  /** Your answer from the Inbox. */
  async decide(jobId: string, decision: 'apply' | 'reject' | 'run'): Promise<void> {
    const job = (await this.#allJobs()).find((candidateJob) => candidateJob.id === jobId);

    if (!job || !isOpenInboxJob(job)) {
      throw new TurnError(HTTP_STATUS.notFound, 'that request is no longer in the Inbox');
    }

    if (decision === 'reject') return this.#rejectJob(job);
    if (decision === 'run') return this.#runJob(job);

    return this.#applyDraft(job);
  }

  async #rejectJob(job: Job): Promise<void> {
    if (job.state === 'working' || job.state === 'applying') {
      throw new TurnError(HTTP_STATUS.conflict, 'that request is being worked on');
    }

    await this.#setJobState(job, 'rejected');
    await this.#auditReply({ chatId: job.chatId ?? 'orchestrator', outcome: 'rejected', targetUuids: [job.block] });
  }

  async #runJob(job: Job): Promise<void> {
    if (job.state !== 'backlog' && job.state !== 'failed') {
      throw new TurnError(HTTP_STATUS.conflict, 'that request is not waiting to run');
    }

    // An old queued Inbox request now uses the safe direct-answer flow too.
    await this.#setJobState(job, 'queued', { flow: 'reply' });
    this.#scheduleJobs();
  }

  async #applyDraft(job: Job): Promise<void> {
    if (job.state !== 'draft' || !job.reply) throw new TurnError(HTTP_STATUS.conflict, 'that request has no draft yet');

    const { reply, chatId = 'orchestrator' } = job;
    await this.#setJobState(job, 'applying');

    try {
      await this.#writeReply(job, { text: reply, chatId });
    } catch (error) {
      // The draft stays, so you can try again or reject it.
      await this.#setJobState(job, 'draft', { note: `Not saved: ${(error as Error).message}` });
    }
  }
}

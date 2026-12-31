import type {
  InvestigationEstimate,
  InvestigationRequest,
  InvestigationSummary,
} from '../../../core/src/contracts/investigations.ts';
import type { ModelChoice } from '../../../core/src/contracts/orchestrator-settings.ts';
import type { WorkLimits } from '../../../core/src/contracts/work-limits.ts';
import { LOCAL_MODEL_CONTEXT_CHARS_PER_TOKEN } from '../../../core/src/shared/local-model-context.ts';
import type { ContentReview } from '../approvals/content-review/index.ts';
import { AnswerFormatError, BACKGROUND_ERROR, BackgroundQuestions } from '../providers/background-questions.ts';
import type { BackgroundModel } from '../providers/background-questions.ts';
import type { AuditLog } from '../observability/audit-log/index.ts';
import type { Provider } from '../providers/provider-types.ts';
import type { WriteToolDeps } from '../tools/graph-write-tools/index.ts';
import { userCall } from '../tools/graph-write-tools/user-call.ts';
import { ToolInputError } from '../tools/tool-contracts/index.ts';
import { parseReply } from './investigation-answer.ts';
import { splitWords } from './investigation-page.ts';
import { forgetProject, investigationsOf, summaryOf } from './investigation-records.ts';
import type { NoteReader, Step, StepAnswer, StoredInvestigation } from './investigation-types.ts';
import { INVESTIGATION_ERROR } from './investigations.ts';
import type { Investigations } from './investigations.ts';

const TOOL = 'investigation';
/** The task and what was found before, which every step sends again. */
const STEP_OVERHEAD_CHARACTERS = 6_000;

export const RUNNER_ERROR = {
  ...BACKGROUND_ERROR,
  busy: 'Another investigation is running. Stop it first.',
  stopped: 'It stopped because Logseq moved to another graph.',
} as const;

export type RunnerDeps = {
  prompt?: () => Promise<string>;
  investigations: Investigations;
  writes: WriteToolDeps;
  providers: () => readonly Provider[];
  limits: () => Promise<WorkLimits>;
  review?: ContentReview | undefined;
  audit?: Pick<AuditLog, 'record'> | undefined;
};

type Run = { uuid: string; model: BackgroundModel; controller: AbortController; maxNotes: number };
type ActiveRun = Run & { done: Promise<void> };
/** Why the last run ended by itself. Kept until the next one. */
type Ending = { model: string; problem?: string };

/** Works on an investigation in the background, one at a time. Every step is a new request that knows only its own text. */
export class InvestigationRunner {
  readonly #dependencies: RunnerDeps;
  readonly #questions: BackgroundQuestions;
  readonly #endings = new Map<string, Ending>();
  #run: ActiveRun | null = null;

  constructor(dependencies: RunnerDeps) {
    const { providers, limits, review, audit, writes } = dependencies;
    this.#dependencies = dependencies;
    this.#questions = new BackgroundQuestions({
      ...{ tool: TOOL, providers, limits, review, audit, policy: writes.policy },
    });
  }

  get isBusy(): boolean {
    return this.#run !== null;
  }

  isRunning(uuid: string): boolean {
    return this.#run?.uuid === uuid.toLowerCase();
  }

  async list(project: string): Promise<InvestigationSummary[]> {
    const { investigations, writes } = this.#dependencies;
    const known = await investigationsOf(writes, investigations.store, project);
    return known.map(({ stored, block }) => {
      const summary = summaryOf(stored, block);
      if (this.isRunning(stored.uuid)) return { ...summary, state: 'running', model: this.#run?.model.label };

      return { ...summary, ...this.#endings.get(stored.uuid) };
    });
  }

  async estimate(project: string, request: InvestigationRequest): Promise<InvestigationEstimate> {
    const { provider, maxCharacters } = await this.#questions.model(request.choice);
    const { scope, words } = request;
    const selection = { project, scope, words: splitWords(words) };
    const { notes, characters } = await this.#dependencies.investigations.count(selection, provider);
    const steps = Math.ceil(characters / maxCharacters);
    const sent = characters + steps * STEP_OVERHEAD_CHARACTERS;
    return { notes, tokens: Math.ceil(sent / LOCAL_MODEL_CONTEXT_CHARS_PER_TOKEN) };
  }

  async start(project: string, { question, scope, words, choice, maxNotes }: InvestigationRequest): Promise<string> {
    this.#requireFree();
    const model = await this.#questions.model(choice);
    const { investigations, writes } = this.#dependencies;
    const call = await userCall(writes, { project });
    const stored = await investigations.create(call, { question, scope, words: splitWords(words) }, true);
    this.#begin(stored, model, maxNotes);
    return stored.uuid;
  }

  async resume(uuid: string, choice: ModelChoice, maxNotes?: number): Promise<void> {
    this.#requireFree();
    const model = await this.#questions.model(choice);
    const stored = await this.#dependencies.investigations.store.get(uuid);
    if (!stored) throw new ToolInputError(INVESTIGATION_ERROR.unknown);

    this.#begin(stored, model, maxNotes);
  }

  /** Waits until nothing is written any more. A step that was not finished is taken again later. */
  async stop(problem?: string): Promise<void> {
    const run = this.#run;
    if (!run) return;

    run.controller.abort();
    await run.done;
    if (problem !== undefined) this.#endings.set(run.uuid, { model: run.model.label, problem });
  }

  /** The records of a project that the user removed. What was found stays on its page. */
  async forgetProject(project: string): Promise<void> {
    const { store } = this.#dependencies.investigations;
    const running = this.#run && (await store.get(this.#run.uuid));

    if (running?.project === project.toLowerCase()) await this.stop();

    await forgetProject(store, project);
  }

  #requireFree(): void {
    if (this.#run) throw new ToolInputError(RUNNER_ERROR.busy);
  }

  #begin(stored: StoredInvestigation, model: BackgroundModel, maxNotes = Infinity): void {
    // Two clicks can both have waited for the model list.
    this.#requireFree();
    const { uuid } = stored;
    this.#endings.delete(uuid);
    this.#dependencies.investigations.refresh(uuid);
    const controller = new AbortController();
    const run: Run = { uuid, model, controller, maxNotes };
    const done = this.#work(run, stored)
      .then(() => {
        this.#endings.set(uuid, { model: model.label });
      })
      .catch((error: unknown) => {
        const isStopped = controller.signal.aborted;
        this.#endings.set(uuid, { model: model.label, ...(isStopped ? {} : { problem: (error as Error).message }) });
      })
      .finally(() => {
        this.#run = null;
      });
    this.#run = { ...run, done };
  }

  async #work(run: Run, { project, uuid }: StoredInvestigation): Promise<void> {
    const { investigations, writes } = this.#dependencies;
    const { provider, maxCharacters } = run.model;
    const { locality } = provider;

    const guidance = await this.#dependencies.prompt?.();
    let read = 0;

    while (read < run.maxNotes) {
      run.controller.signal.throwIfAborted();
      const reader: NoteReader = { locality, maxCharacters, maxNotes: run.maxNotes - read };
      const step = await investigations.nextStep(uuid, await userCall(writes, { project, locality }), reader);
      if (!step) return;

      const answer = await this.#answer(run, guidance ? { ...step, task: [guidance, step.task].join('\n\n') } : step);
      run.controller.signal.throwIfAborted();
      await investigations.save(step.id, answer, await userCall(writes, { project, locality }));
      read += step.kind === 'read' ? step.notes : 0;
    }
  }

  #answer({ uuid, model, controller }: Run, { id, kind, task, text, sentUuids }: Step): Promise<StepAnswer> {
    return this.#questions.ask({
      ...{ model, about: { id: uuid, step: id }, systemPrompt: task, text, sentUuids, signal: controller.signal },
      parse: (reply) => {
        const answer = parseReply(reply);
        if (kind === 'answer' && answer.answer.length === 0) throw new AnswerFormatError('the answer is empty');

        return answer;
      },
    });
  }
}

import type { Effort } from '../../../../../core/src/contracts/provider.ts';
import { chainOf, formatDateTime, isPage } from '../../../../../core/src/graph/graph-entities.ts';
import { JOB_STATUS } from '../../../../../core/src/jobs/task-jobs.ts';
import type { StartTurnInput } from '../../../chats/turn-runner/index.ts';
import { TurnError } from '../../../chats/turn-runner/index.ts';
import { log } from '../../../observability/orchestrator-logger/index.ts';
import { safeException } from '../../../observability/orchestrator-logger/graph-exception.ts';
import { visibleTo } from '../../../policy/privacy-policy/index.ts';
import type { Provider } from '../../../providers/provider-types.ts';
import { pickModel } from '../../../providers/provider-utils.ts';
import { JOB_NOTE } from '../jobs-constants.ts';
import { isNothingNew, runTurn } from '../run-turn.ts';
import type { TurnEnd } from '../run-turn.ts';
import { readAnswer, taskResult } from './task-answer.ts';
import type { TaskAnswer } from './task-answer.ts';
import { openStepsReminder, TASK_NOTE, taskRequest } from './task-jobs-constants.ts';
import { chatTitle } from './task-title.ts';
import { abandonedSteps, countLeft, isOpenStep, readTaskTree, visibleSteps } from './task-tree.ts';
import type { TaskTree } from './task-tree.ts';
import { TaskStatuses } from './task-statuses.ts';
import type { TaskJobDependencies, TaskRunOptions, TaskRunOutcome } from './types.ts';

/** One run of a tagged task: a new chat in the background, which goes through its subtasks. */

type Target = { provider: Provider; model: string; effort: Effort };
type Run = TaskRunOptions & { target: Target; tree: TaskTree; chatId: string; title: string };

/** The task can be started again by setting it to Doing. */
function notDone(state: TaskRunOutcome['state'], note: string): TaskRunOutcome {
  return { state, status: JOB_STATUS.ready, note };
}

export class TaskRunner {
  readonly #dependencies: TaskJobDependencies;
  readonly #statuses: TaskStatuses;

  constructor(dependencies: TaskJobDependencies) {
    this.#dependencies = dependencies;
    this.#statuses = new TaskStatuses(dependencies.writes);
  }

  async run(options: TaskRunOptions): Promise<TaskRunOutcome> {
    try {
      return await this.#run(options);
    } catch (error) {
      log.error('a job task failed', safeException(error));
      return notDone('failed', error instanceof TurnError ? error.message : JOB_NOTE.unexpected);
    }
  }

  async #run(options: TaskRunOptions): Promise<TaskRunOutcome> {
    const target = await this.#target();
    if (typeof target === 'string') return notDone('failed', target);

    const { reader, policy, store, writes } = this.#dependencies;
    const tree = await readTaskTree(reader, options.uuid);
    if (!tree) return notDone('skipped', JOB_NOTE.gone);

    const { root } = tree;
    const { visibility } = policy.evaluate({ node: root, chain: chainOf(root) });
    if (!visibleTo(visibility, target.provider.locality)) return notDone('skipped', JOB_NOTE.hidden);

    const title = await chatTitle(this.#dependencies, root, target.provider.locality);
    const { id: chatId } = await store.create(title);
    const run: Run = { ...options, target, tree, chatId, title };
    run.run.chatId = chatId;
    writes.jobTasks?.set(chatId, options.uuid);

    try {
      return await this.#work(run);
    } finally {
      writes.jobTasks?.delete(chatId);
      await this.#putBack(run);
    }
  }

  /** The model for these tasks or else of a new chat, or why it can't do this. Another one is never chosen in its place. */
  async #target(): Promise<Target | string> {
    const { settings } = this.#dependencies;
    const wanted = (await settings.rules()).model ?? (await settings.defaultModel());
    const target = await pickModel(this.#dependencies.turns.providers(), wanted);
    if (!target) return TASK_NOTE.noModel(wanted.model);

    const info = (await target.provider.models()).find(({ id }) => id === target.model);
    const efforts = info?.efforts ?? [];
    const effort = efforts.includes(wanted.effort) ? wanted.effort : (efforts[0] ?? 'auto');
    return { ...target, effort };
  }

  async #work(run: Run): Promise<TaskRunOutcome> {
    const { provider } = run.target;
    const first = await this.#ask(run, await this.#firstRequest(run));
    const end = first.reply === null || run.isStopped() ? first : await this.#finishSteps(run, first);
    if (run.isStopped()) return notDone('stopped', TASK_NOTE.stopped);
    // Another graph has other notes, so nothing of this run may go there.
    if (!(await this.#isSameGraph(run))) return notDone('stopped', JOB_NOTE.otherGraph);
    if (end.isTooLong) return notDone('failed', JOB_NOTE.tooLong);
    if (end.reply === null) return notDone('failed', JOB_NOTE.unfinished(provider.label));

    const answer = readAnswer(end.reply);
    const problem = await this.#keep(run, answer);
    const { status, note } = await this.#result(run, answer);
    const notes = [note, problem].filter(Boolean).join(' ');
    return { state: 'done', status, ...(notes === '' ? {} : { note: notes }) };
  }

  async #ask({ run, chatId, onCard, isStopped }: Run, request: StartTurnInput): Promise<TurnEnd> {
    // Stopped while its notes were read: there was no turn to stop yet.
    if (isStopped()) return { turnId: '', reply: null, isTooLong: false };

    return runTurn(this.#dependencies, { run, chatId, onCard, request });
  }

  async #isSameGraph({ graph }: Run): Promise<boolean> {
    await this.#dependencies.ensureGraph();
    return this.#dependencies.graph() === graph;
  }

  async #firstRequest(run: Run): Promise<StartTurnInput> {
    const { uuid, chatId, target, tree, title } = run;
    const { locality } = target.provider;
    const { policy, audit, aiTagNames } = this.#dependencies;
    const { known: aiTags } = await aiTagNames();
    const { text: outline, sentUuids, hiddenCount } = await this.#dependencies.settings.read(uuid, locality);
    const [parent] = chainOf(tree.root);
    const steps = visibleSteps(tree, policy, locality).filter(isOpenStep);
    await audit.record({ kind: 'tool', chatId, tool: 'job_task', locality, sentUuids, hiddenCount });
    return {
      ...(await this.#request(run, taskRequest(outline, steps.length, aiTags))),
      display: title,
      // What it stands under often says what it is about. The Orchestrator reads it for this model.
      contextUuids: parent?.uuid && !isPage(parent) ? [parent.uuid.toLowerCase()] : [],
    };
  }

  async #request({ target }: Run, text: string): Promise<StartTurnInput> {
    const { provider, model, effort } = target;
    const { allow, web } = await this.#dependencies.settings.rules();
    return {
      ...{ text, providerId: provider.id, model, effort, contextUuids: [], mode: 'job' },
      web: web && provider.webSearch === true,
      options: { auto: allow },
    };
  }

  /** Small models forget to say how far they are. They are asked once. */
  async #finishSteps(run: Run, first: TurnEnd): Promise<TurnEnd> {
    if (!(await this.#isSameGraph(run))) return first;

    const { policy, reader } = this.#dependencies;
    const { target, uuid } = run;
    const tree = await readTaskTree(reader, uuid);
    const open = tree ? visibleSteps(tree, policy, target.provider.locality).filter(isOpenStep) : [];
    if (open.length === 0) return first;

    // By id only: the titles are in the chat already, as this model may see them.
    const text = openStepsReminder(open.flatMap(({ uuid: id }) => id ?? []));
    const second = await this.#ask(run, { ...(await this.#request(run, text)), display: TASK_NOTE.reminder });
    // Its first answer is still an answer.
    return second.reply === null && !second.isTooLong ? { ...second, reply: first.reply } : second;
  }

  async #result({ uuid, target }: Run, { needsUser }: TaskAnswer): Promise<{ status: string; note?: string }> {
    const { reader, policy } = this.#dependencies;
    const tree = await readTaskTree(reader, uuid);
    if (!tree) return { status: JOB_STATUS.done };

    const seen = new Set(visibleSteps(tree, policy, target.provider.locality));
    const hidden = tree.steps.filter((step) => !seen.has(step) && isOpenStep(step)).length;
    return taskResult(needsUser, { ...countLeft([...seen]), hidden });
  }

  /** Nobody read the answer, so it is written as plain words. A local model's answer stays local. */
  async #keep({ uuid, chatId, run: record, target }: Run, { text }: TaskAnswer): Promise<string | undefined> {
    const run = record;
    if (text === '' || isNothingNew(text)) return undefined;

    const { actions, audit, settings, now = Date.now } = this.#dependencies;
    if (!(await settings.rules()).savesResult) return undefined;

    const { locality } = target.provider;

    try {
      const added = await actions.postReply({
        ...{ uuid, text: `${formatDateTime(now())}\n${text}`, comment: false, locality },
      });
      const [block] = added;
      if (block) run.block = block;

      const targetUuids = [uuid, ...added];
      await audit.record({ kind: 'write', tool: 'job_result', outcome: 'applied', locality, chatId, targetUuids });
      return undefined;
    } catch (error) {
      log.warn('could not write the answer of a job task', safeException(error));
      return JOB_NOTE.notSaved((error as Error).message);
    }
  }

  /** A run that ended early leaves no subtask in Doing that nobody works on. */
  async #putBack({ uuid, graph, tree }: Run): Promise<void> {
    if (this.#dependencies.graph() !== graph) return;

    const after = await readTaskTree(this.#dependencies.reader, uuid).catch(() => null);
    if (!after) return;

    const change = { from: [JOB_STATUS.working], to: JOB_STATUS.ready, graph };
    await this.#statuses.writeAll(abandonedSteps(tree, after), change);
  }
}

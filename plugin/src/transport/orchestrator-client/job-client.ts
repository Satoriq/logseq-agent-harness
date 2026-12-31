import type { ModelChoice } from '../../../../core/src/contracts/orchestrator-settings.ts';
import type { ConditionTrial, JobAction, JobList, JobSettings } from '../../../../core/src/contracts/scheduled-jobs.ts';
import type { TaskJobAction, TaskJobList, TaskJobRules } from '../../../../core/src/contracts/task-jobs.ts';
import type { TriggerAnswer } from '../../../../core/src/jobs/trigger-prompt.ts';
import type { CodeRule } from '../../../../core/src/jobs/trigger-rule.ts';
import type { OrchestratorRequest } from './types';

/** A model reads the user's words here, twice when its first answer has the wrong shape. */
const WORDS_TIMEOUT_MS = 180_000;
/** Saving reads the graph, for the notes that a trigger holds for already. */
const SAVE_TIMEOUT_MS = 60_000;

type Request = <T>(request: OrchestratorRequest) => Promise<T>;

function jobPath(id: string, action = ''): string {
  return `/v1/jobs/${encodeURIComponent(id)}${action}`;
}

/** The Orchestrator's routes for jobs. Every change answers with the whole list. */
export class JobClient {
  readonly #request: Request;

  constructor(request: Request) {
    this.#request = request;
  }

  list(): Promise<JobList> {
    return this.#request({ method: 'GET', path: '/v1/jobs' });
  }

  create(settings: JobSettings): Promise<JobList> {
    return this.#request({ method: 'POST', path: '/v1/jobs', body: settings, timeoutMs: SAVE_TIMEOUT_MS });
  }

  update(id: string, settings: JobSettings): Promise<JobList> {
    return this.#request({ method: 'POST', path: jobPath(id), body: settings, timeoutMs: SAVE_TIMEOUT_MS });
  }

  editPrompt(id: string, text: string): Promise<JobList> {
    return this.#request({ method: 'POST', path: jobPath(id, '/prompt'), body: { text } });
  }

  remove(id: string): Promise<JobList> {
    return this.#request({ method: 'POST', path: jobPath(id, '/delete'), body: {} });
  }

  /** `note` is the page that a job which starts from a note is tried on. */
  act(id: string, action: JobAction, note?: string): Promise<JobList> {
    const body = { action, ...(note === undefined ? {} : { note }) };
    return this.#request({ method: 'POST', path: jobPath(id, '/action'), body, timeoutMs: SAVE_TIMEOUT_MS });
  }

  /** Turns the user's sentence into a condition, or changes the one there is. */
  readTrigger(words: string, model: ModelChoice, current?: CodeRule): Promise<TriggerAnswer> {
    const body = { words, model, ...(current ? { current } : {}) };
    return this.#request({ method: 'POST', path: '/v1/job-trigger', body, timeoutMs: WORDS_TIMEOUT_MS });
  }

  /** What a condition says about a page now. Nothing starts. */
  tryCondition(rule: CodeRule, note: string): Promise<ConditionTrial> {
    return this.#request({
      method: 'POST',
      path: '/v1/job-condition',
      body: { rule, note },
      timeoutMs: SAVE_TIMEOUT_MS,
    });
  }

  /** The user's own tasks with the tag #job. The Orchestrator looks for them in the graph. */
  tasks(): Promise<TaskJobList> {
    return this.#request({ method: 'GET', path: '/v1/job-tasks', timeoutMs: SAVE_TIMEOUT_MS });
  }

  actOnTask(id: string, action: TaskJobAction): Promise<TaskJobList> {
    const path = `/v1/job-tasks/${encodeURIComponent(id)}/action`;
    return this.#request({ method: 'POST', path, body: { action }, timeoutMs: SAVE_TIMEOUT_MS });
  }

  /** For all tasks with the tag in the open graph. */
  saveTaskRules(rules: TaskJobRules): Promise<TaskJobList> {
    return this.#request({ method: 'POST', path: '/v1/job-task-rules', body: rules, timeoutMs: SAVE_TIMEOUT_MS });
  }

  /** Notes that changed, by id only. `taskUuids` are tasks with the tag #job. None of them is an @ai request. */
  notesChanged(uuids: readonly string[], taskUuids: readonly string[]): Promise<unknown> {
    const body = { uuids: [...uuids], taskUuids: [...taskUuids], aiUuids: [] };
    return this.#request({ method: 'POST', path: '/v1/graph-events', body });
  }
}

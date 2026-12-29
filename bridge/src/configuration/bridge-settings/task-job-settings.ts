import { DEFAULT_TASK_RUNS_PER_DAY } from '../../../../core/src/contracts/task-jobs.ts';
import type { TaskJobRules } from '../../../../core/src/contracts/task-jobs.ts';
import { JobSettingsError, parseTaskJobRules } from '../../../../core/src/jobs/job-settings.ts';
import { isRecord } from '../../../../core/src/shared/guards.ts';
import type { SettingsFile, StoredSettings } from './types.ts';

type Permissions = Pick<TaskJobRules, 'allow' | 'web'>;
type TaskJobSettingsOptions = SettingsFile & {
  graph: () => string | null;
};

const NO_GRAPH = 'Open a graph in Logseq first.';
const NOTHING_ALLOWED: Permissions = { allow: { writes: false, edits: false, deletes: false }, web: false };

function rulesByGraph({ taskJobs }: StoredSettings): Record<string, unknown> {
  return isRecord(taskJobs) ? taskJobs : {};
}

function rulesWith(permissions: Permissions): TaskJobRules {
  return { ...permissions, model: null, maxPerDay: DEFAULT_TASK_RUNS_PER_DAY, savesResult: true };
}

/** How the AI does the tasks with the tag #job, for each graph. */
export class TaskJobSettings {
  readonly #options: TaskJobSettingsOptions;

  constructor(options: TaskJobSettingsOptions) {
    this.#options = options;
  }

  async rules(): Promise<TaskJobRules> {
    const { read, graph } = this.#options;
    const name = graph();
    const saved = name === null ? undefined : rulesByGraph(await read())[name];
    if (saved === undefined) return rulesWith(NOTHING_ALLOWED);

    try {
      return parseTaskJobRules(saved);
    } catch {
      // Nothing says what a damaged entry allowed.
      return rulesWith(NOTHING_ALLOWED);
    }
  }

  /** Throws JobSettingsError with what to correct. */
  async save(raw: unknown): Promise<TaskJobRules> {
    const rules = parseTaskJobRules(raw);
    const name = this.#options.graph();
    if (name === null) throw new JobSettingsError(NO_GRAPH);

    await this.#options.update((current) => ({ taskJobs: { ...rulesByGraph(current), [name]: rules } }));
    return rules;
  }
}

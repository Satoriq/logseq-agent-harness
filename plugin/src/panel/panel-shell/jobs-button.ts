import type { JobRun } from '../../../../core/src/contracts/scheduled-jobs.ts';
import { JobsDialog } from '../../chat/jobs-dialog/index.ts';
import type { JobsDialogOptions, OpenForm } from '../../chat/jobs-dialog/index.ts';
import { JOB_BUTTON_TEXT } from '../../chat/jobs-dialog/jobs-dialog-constants.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, DOM_ATTRIBUTE, setAttributes } from '../../shared/dom/element.ts';
import { icon } from '../../shared/icon-library/index.ts';
import type { Engines } from './engines.ts';
import { PANEL_CLASS, PANEL_ICON_SIZE_PX } from './panel-shell-constants.ts';
import type { PanelDeps } from './types.ts';

type JobsButtonOptions = {
  signal: AbortSignal;
  dialog: Omit<JobsDialogOptions, 'unfinished' | 'onClosed' | 'onList' | 'onTasks'>;
  /** When the user last looked at the jobs. */
  seenAt: () => number;
  setSeenAt: (moment: number) => void;
};

type WithRuns = { runs: readonly JobRun[] };
/** Both kinds: jobs from the window, and the user's tasks with the tag #job. */
type JobLists = { jobs: readonly WithRuns[]; tasks: readonly WithRuns[] };

/** What the button needs from the panel around it. */
type JobsButtonPanel = Pick<JobsDialogOptions, 'host' | 'page' | 'openChat'> & {
  engines: Engines;
  signal: AbortSignal;
};

/** Runs that ended after `seenAt` with something to see, and runs that wait for the user now. */
export function jobNews(jobs: readonly WithRuns[], seenAt: number): { results: number; waiting: number } {
  const runs = jobs.flatMap((job) => job.runs);
  return {
    waiting: runs.filter(({ state }) => state === 'waiting').length,
    results: runs.filter(({ state, endedAt = 0 }) => (state === 'done' || state === 'failed') && endedAt > seenAt)
      .length,
  };
}

/** The top bar's suitcase. Its number says how many runs have something for the user. */
export class JobsButton {
  readonly root: HTMLButtonElement;
  readonly #options: JobsButtonOptions;
  readonly #count: HTMLElement;
  #dialog: JobsDialog | null = null;
  #unfinished: OpenForm | null = null;
  #lists: JobLists = { jobs: [], tasks: [] };

  constructor(options: JobsButtonOptions) {
    const { doc } = options.dialog;
    const { signal } = options;
    this.#options = options;
    this.root = createButton(doc, {
      ...{ className: PANEL_CLASS.jobsButton, title: JOB_BUTTON_TEXT.title, signal },
      icon: icon(doc, 'suitcase', PANEL_ICON_SIZE_PX),
      onClick: () => this.#open(),
    });
    this.#count = createElement(doc, 'span', { className: PANEL_CLASS.jobsCount, hidden: true });
    this.root.append(this.#count);
  }

  /** Jobs changed, or the panel just connected. */
  async refresh(): Promise<void> {
    if (this.#dialog) {
      await this.#dialog.refresh();
      return;
    }

    // An older Orchestrator has no jobs, and one that is off is reported elsewhere.
    const { port } = this.#options.dialog;
    const [list, tagged] = await Promise.all([port?.list().catch(() => null), port?.tasks().catch(() => null)]);
    if (list) this.#show({ jobs: list.jobs, tasks: tagged?.tasks ?? [] });
  }

  #open(): void {
    this.#dialog = new JobsDialog({
      ...this.#options.dialog,
      unfinished: this.#unfinished,
      onClosed: (unfinished) => {
        this.#unfinished = unfinished;
        this.#dialog = null;
      },
      onList: ({ jobs }) => this.#seen({ jobs }),
      onTasks: ({ tasks }) => this.#seen({ tasks }),
    });
    this.#dialog.open();
  }

  #seen(lists: Partial<JobLists>): void {
    this.#options.setSeenAt(Date.now());
    this.#show(lists);
  }

  #show(lists: Partial<JobLists>): void {
    this.#lists = { ...this.#lists, ...lists };
    const { results, waiting } = jobNews([...this.#lists.jobs, ...this.#lists.tasks], this.#options.seenAt());
    const total = results + waiting;
    this.#count.hidden = total === 0;
    this.#count.textContent = String(total);
    this.root.title = JOB_BUTTON_TEXT.counted(results, waiting);
    setAttributes(this.root, { [DOM_ATTRIBUTE.ariaLabel]: this.root.title });
  }
}

export function createJobsButton(
  { doc, orchestrator, editor, prefs, projects }: PanelDeps,
  { engines, signal, ...panel }: JobsButtonPanel,
): JobsButton {
  return new JobsButton({
    signal,
    dialog: {
      prompts: editor.openGoals ? orchestrator : null,
      ...{ ...panel, doc, port: orchestrator?.jobs ?? null, openBlock: editor.openBlock },
      providers: () => engines.providers.filter(({ id }) => engines.engineFor(id) === 'orchestrator'),
      defaultModel: () => prefs.get(),
      projects: async () => (await projects?.list()) ?? [],
    },
    seenAt: () => prefs.get().jobsSeenAt ?? 0,
    setSeenAt: (jobsSeenAt) => prefs.set({ jobsSeenAt }),
  });
}

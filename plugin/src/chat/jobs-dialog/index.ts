import { JOB_LIMIT } from '../../../../core/src/contracts/scheduled-jobs.ts';
import { editPrompt, promptButton } from '../mode-prompt.ts';
import type { JobAction, JobList, ScheduledJob } from '../../../../core/src/contracts/scheduled-jobs.ts';
import type { TaskJobAction, TaskJobList } from '../../../../core/src/contracts/task-jobs.ts';
import { errorMessage } from '../../../../core/src/shared/errors.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, setChildren } from '../../shared/dom/element.ts';
import { keepFocus } from '../../shared/dom/keep-focus.ts';
import { createStatusLine } from '../../shared/dom/status-line.ts';
import { ModalDialog } from '../../shared/modal-dialog/index.ts';
import { closeMenu } from '../../shared/popup-menu/index.ts';
import { draftOf, fitEffort, newDraft, settingsOf } from './job-draft.ts';
import type { JobDraft } from './job-draft.ts';
import { JobForm } from './job-form.ts';
import { jobItem } from './job-item.ts';
import { JOB_TEMPLATES } from './job-templates-constants.ts';
import { JOB_FORM_TEXT, JOBS_CLASS, JOBS_KEY, JOBS_TEXT } from './jobs-dialog-constants.ts';
import { findModel } from './model-fields.ts';
import { loadingLine } from './run-lines.ts';
import type { RunLineOptions } from './run-lines.ts';
import { taskSection } from './task-section.ts';
import type { JobsDialogOptions, JobsPort, OpenForm } from './types.ts';

export type { JobsDialogOptions, OpenForm } from './types.ts';

type ActionButton = { label: string; title: string; isPrimary?: boolean; onClick: () => void };

/** The user's jobs, and the form for one of them in the same window. */
export class JobsDialog {
  readonly #options: JobsDialogOptions;
  readonly #modal: ModalDialog;
  #jobs: ScheduledJob[] | null = null;
  /** Why there is no list of jobs. */
  #jobsProblem = '';
  /** Null until they are found, and with an Orchestrator that is older than them. */
  #tasks: TaskJobList | null = null;
  #hasNoTasks = false;
  #areRulesOpen = false;
  #form: OpenForm | null;
  #isBusy = false;
  /** The job whose deletion waits for an answer. */
  #askedJob: string | null = null;
  readonly #openRuns = new Set<string>();

  constructor(options: JobsDialogOptions) {
    const { doc, host, onClosed } = options;
    this.#options = options;
    this.#form = options.unfinished;
    this.#modal = new ModalDialog({
      size: 'wide',
      ...{ document: doc, host, label: JOBS_TEXT.title, title: JOBS_TEXT.title, closeTitle: JOBS_TEXT.close },
      ...{ instanceKey: JOBS_KEY, dialogClassName: JOBS_CLASS.dialog },
      onClose: () => {
        closeMenu();
        onClosed(this.#form);
      },
    });
  }

  open(): void {
    this.#render();
    if (this.#form) this.#say(JOB_FORM_TEXT.unfinished);

    this.#modal.open();
    void this.refresh();
  }

  /** The Orchestrator reported a change. A form that is open stays as it is. */
  async refresh(): Promise<void> {
    const { port } = this.#options;
    if (!port) return;

    // Finding the tasks takes longer, because the Orchestrator looks for them in the graph.
    const tasks = port.tasks().then(
      (list) => this.#takeTasks(list),
      () => this.#missTasks(),
    );

    try {
      this.#take(await port.list());
    } catch (error) {
      this.#missJobs(errorMessage(error, JOBS_TEXT.failed));
    }

    await tasks;
  }

  /** A list that was read before stays on screen. */
  #missJobs(problem: string): void {
    if (this.#modal.isClosed) return;

    this.#jobsProblem = problem;
    if (this.#jobs) this.#say(problem, true);
    else if (!this.#form) this.#render();
  }

  #missTasks(): void {
    if (this.#modal.isClosed) return;

    this.#hasNoTasks = true;
    if (!this.#tasks && !this.#form) this.#render();
  }

  #takeTasks(list: TaskJobList): void {
    if (this.#modal.isClosed) return;

    this.#tasks = list;
    this.#options.onTasks(list);
    if (!this.#form) this.#render();
  }

  #take(list: JobList): void {
    if (this.#modal.isClosed) return;

    this.#jobs = list.jobs;
    this.#options.onList(list);
    if (!this.#form) this.#render();
  }

  // ---------- drawing ----------

  #render(): void {
    const { port } = this.#options;
    if (port && this.#form) this.#renderForm(port, this.#form);
    else this.#renderList(port);
  }

  #renderList(port: JobsPort | null): void {
    const { doc } = this.#options;
    keepFocus(this.#modal.dialog, () => {
      setChildren(this.#modal.body, [
        createStatusLine(doc, JOBS_TEXT.about),
        this.#options.prompts && promptButton(doc, this.#options.prompts, 'jobs'),
        port ? this.#list(port) : createStatusLine(doc, JOBS_TEXT.noOrchestrator, 'bad'),
        port && this.#taskList(port),
        port && this.#jobs?.length === 0 && this.#ideas(),
        createStatusLine(doc, JOBS_TEXT.onlyOpen),
      ]);
      const add = { label: JOBS_TEXT.add, title: JOBS_TEXT.addTitle, isPrimary: true };
      this.#showActions(port ? [{ ...add, onClick: () => this.#openNew() }] : []);
    });
  }

  #list(port: JobsPort): HTMLElement {
    const { doc } = this.#options;

    if (!this.#jobs) {
      return this.#jobsProblem === ''
        ? loadingLine(doc, JOBS_TEXT.loading)
        : createStatusLine(doc, this.#jobsProblem, 'bad');
    }

    if (this.#jobs.length === 0) return createStatusLine(doc, JOBS_TEXT.empty);

    return createElement(doc, 'ul', {
      className: JOBS_CLASS.list,
      children: this.#jobs.map((job) => this.#item(job, port)),
    });
  }

  #taskList(port: JobsPort): HTMLElement {
    const { doc, providers, defaultModel } = this.#options;
    return taskSection({
      prompts: this.#options.prompts,
      ...{ doc, signal: this.#modal.lifecycleSignal, providers: providers(), defaultModel: defaultModel() },
      ...{ list: this.#tasks, hasFailed: this.#hasNoTasks, areRulesOpen: this.#areRulesOpen },
      toggleRules: () => {
        this.#areRulesOpen = !this.#areRulesOpen;
        this.#render();
      },
      saveRules: (rules) =>
        void this.#change(async () => {
          this.#takeTasks(await port.saveTaskRules(rules));
        }),
      optionsFor: (id) => ({
        ...this.#runOptions(id),
        act: (action: TaskJobAction) =>
          void this.#change(async () => {
            this.#takeTasks(await port.actOnTask(id, action));
          }),
      }),
    });
  }

  /** For the rows of both lists. */
  #runOptions(id: string): RunLineOptions {
    return {
      ...{ doc: this.#options.doc, signal: this.#modal.lifecycleSignal, now: Date.now(), isBusy: this.#isBusy },
      areRunsOpen: this.#openRuns.has(id),
      openChat: (chat) => this.#leaveFor(() => this.#options.openChat(chat)),
      openBlock: (uuid) => this.#leaveFor(() => this.#options.openBlock(uuid)),
      showRuns: (isOpen) => {
        if (isOpen) this.#openRuns.add(id);
        else this.#openRuns.delete(id);
      },
    };
  }

  #ideas(): HTMLElement {
    const { doc } = this.#options;
    const title = createElement(doc, 'h3', { className: JOBS_CLASS.sectionTitle, text: JOBS_TEXT.ideas });
    const ideas = createElement(doc, 'div', {
      className: JOBS_CLASS.list,
      children: JOB_TEMPLATES.map(({ label, about, draft }) =>
        createButton(doc, {
          ...{ className: JOBS_CLASS.idea, title: about, signal: this.#modal.lifecycleSignal },
          content: [createElement(doc, 'strong', { text: label }), createStatusLine(doc, about)],
          onClick: () => this.#openNew(draft),
        }),
      ),
    });
    return createElement(doc, 'section', { className: JOBS_CLASS.section, children: [title, ideas] });
  }

  #item(job: ScheduledJob, port: JobsPort): HTMLElement {
    const { id } = job;
    return jobItem(job, {
      ...{ ...this.#runOptions(id), page: this.#options.page(), isAsking: this.#askedJob === id },
      act: (action) => void this.#act(port, job, action),
      editPrompt: () =>
        editPrompt(this.#options.doc, {
          title: `${job.name} prompt`,
          limit: JOB_LIMIT.instructionChars,
          required: true,
          read: () => Promise.resolve(job.instructions),
          save: async (text) => this.#take(await port.editPrompt(id, text)),
        }),
      edit: () => this.#openForm({ id, draft: draftOf(job, Date.now()) }),
      copy: () => this.#openForm({ id: null, draft: { ...draftOf(job, Date.now()), name: '' } }),
      ask: (isAsking) => {
        this.#askedJob = isAsking ? id : null;
        this.#render();
      },
      remove: () => void this.#changeJobs(() => port.remove(id)),
    });
  }

  #renderForm(port: JobsPort, open: OpenForm): void {
    const { doc, providers, projects, defaultModel } = this.#options;
    const isNew = open.id === null;
    const { draft } = open;
    const form = new JobForm({
      scroller: this.#modal.body,
      ...{ doc, signal: this.#modal.lifecycleSignal, port, providers: providers(), draft, isNew },
      ...{ page: this.#options.page(), defaultModel: defaultModel() },
      onEdit: () => this.#say(''),
    });
    const title = isNew ? JOB_FORM_TEXT.newTitle : JOB_FORM_TEXT.editTitle;
    setChildren(this.#modal.body, [
      createElement(doc, 'h3', { className: JOBS_CLASS.formTitle, text: title }),
      form.root,
    ]);
    this.#showFormActions(port, open);
    this.#modal.body.scrollTop = 0;
    void projects()
      .then((found) => {
        if (this.#form === open && !this.#modal.isClosed) form.showProjects(found);
      })
      .catch(() => undefined);
  }

  #showFormActions(port: JobsPort, { id }: OpenForm): void {
    const save =
      id === null
        ? { label: JOB_FORM_TEXT.create, title: JOB_FORM_TEXT.createTitle }
        : { label: JOB_FORM_TEXT.save, title: JOB_FORM_TEXT.saveTitle };
    this.#showActions([
      { label: JOB_FORM_TEXT.cancel, title: JOB_FORM_TEXT.cancelTitle, onClick: () => this.#closeForm() },
      { ...save, isPrimary: true, onClick: () => void this.#save(port) },
    ]);
  }

  #showActions(buttons: readonly ActionButton[]): void {
    setChildren(
      this.#modal.actions,
      buttons.map(({ label, title, isPrimary, onClick }) =>
        createButton(this.#options.doc, {
          ...{ className: isPrimary ? JOBS_CLASS.primaryButton : JOBS_CLASS.secondaryButton, label, title, onClick },
          ...{ disabled: this.#isBusy, signal: this.#modal.lifecycleSignal },
        }),
      ),
    );
  }

  #say(text: string, isProblem = false): void {
    setChildren(this.#modal.notice, [
      text !== '' && createStatusLine(this.#options.doc, text, isProblem ? 'bad' : 'neutral'),
    ]);
  }

  // ---------- the form ----------

  #openNew(idea: Partial<JobDraft> = {}): void {
    const draft = { ...newDraft(Date.now()), ...this.#startingModel(), ...idea };
    this.#openForm({ id: null, draft });
  }

  /** The model of a new chat if the Orchestrator has it, else the Orchestrator's first one. */
  #startingModel(): Pick<JobDraft, 'model' | 'effort'> {
    const providers = this.#options.providers();
    const wanted = this.#options.defaultModel();
    const first = providers.find(({ models }) => models.length > 0);
    const fallback = first?.models[0] ? { provider: first.id, model: first.models[0].id } : null;
    const model = findModel(providers, wanted) ? wanted : fallback;
    return { model, effort: fitEffort('auto', findModel(providers, model)?.model) };
  }

  #openForm(form: OpenForm): void {
    this.#form = form;
    this.#say('');
    this.#render();
    this.#modal.dialog.focus();
  }

  #closeForm(): void {
    this.#form = null;
    this.#say('');
    this.#render();
    this.#modal.dialog.focus();
  }

  async #save(port: JobsPort): Promise<void> {
    const form = this.#form;
    if (!form) return;

    this.#say(JOB_FORM_TEXT.saving);
    const isSaved = await this.#changeJobs(async () => {
      const settings = settingsOf(form.draft);
      const list = await (form.id === null ? port.create(settings) : port.update(form.id, settings));
      this.#form = null;
      return list;
    });
    if (isSaved) this.#modal.dialog.focus();
  }

  // ---------- changes ----------

  async #act(port: JobsPort, job: ScheduledJob, action: JobAction): Promise<void> {
    const note = action === 'run' && job.start.on === 'change' ? this.#options.page()?.uuid : undefined;
    await this.#changeJobs(() => port.act(job.id, action, note));
  }

  async #changeJobs(run: () => Promise<JobList>): Promise<boolean> {
    return this.#change(async () => {
      const list = await run();
      this.#askedJob = null;
      this.#take(list);
    });
  }

  /** One at a time. False when it did not work, with the reason on screen. */
  async #change(run: () => Promise<void>): Promise<boolean> {
    const { port } = this.#options;
    if (this.#isBusy || !port) return false;

    this.#setBusy(port, true);
    let problem = '';

    try {
      await run();
    } catch (error) {
      problem = errorMessage(error, JOBS_TEXT.failed);
    }

    if (this.#modal.isClosed) return false;

    this.#setBusy(port, false);
    this.#say(problem, true);
    this.#holdFocus();
    return problem === '';
  }

  /** The form keeps its boxes, so only its buttons are drawn again. */
  #setBusy(port: JobsPort, isBusy: boolean): void {
    this.#isBusy = isBusy;
    if (this.#form) this.#showFormActions(port, this.#form);
    else this.#renderList(port);
  }

  /** The button that was pressed can be gone or off now. */
  #holdFocus(): void {
    const { dialog } = this.#modal;
    if (!dialog.contains(dialog.ownerDocument.activeElement)) dialog.focus({ preventScroll: true });
  }

  /** The window makes room for what it opens. */
  #leaveFor(open: () => void): void {
    this.#modal.close();
    open();
  }
}

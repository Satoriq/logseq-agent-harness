import { promptButton } from '../mode-prompt.ts';
import type { PromptPort } from '../mode-prompt.ts';
import type { ModelChoice } from '../../../../core/src/contracts/orchestrator-settings.ts';
import type {
  InvestigationEstimate,
  InvestigationRequest,
  InvestigationSummary,
} from '../../../../core/src/contracts/investigations.ts';
import type { ProjectSummary } from '../../../../core/src/contracts/projects.ts';
import { errorMessage } from '../../../../core/src/shared/errors.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, setChildren } from '../../shared/dom/element.ts';
import { createStatusLine } from '../../shared/dom/status-line.ts';
import { ModalDialog } from '../../shared/modal-dialog/index.ts';
import { closeMenu } from '../../shared/popup-menu/index.ts';
import { InvestigationForm } from './investigation-form.ts';
import type { InvestigationDraft } from './investigation-form.ts';
import {
  INVESTIGATIONS_CLASS,
  INVESTIGATIONS_KEY,
  INVESTIGATIONS_TEXT,
  REFRESH_MS,
  STATE_LABEL,
} from './investigations-dialog-constants.ts';

/** All of it needs a running Orchestrator, which reads the notes and asks the model. */
export type InvestigationsPort = {
  list: (project: string) => Promise<InvestigationSummary[]>;
  estimate: (project: string, request: InvestigationRequest) => Promise<InvestigationEstimate>;
  start: (project: string, request: InvestigationRequest) => Promise<unknown>;
  stop: (uuid: string) => Promise<unknown>;
  goOn: (uuid: string, choice: ModelChoice) => Promise<unknown>;
};

/** The model of the chat, or null for one that the Orchestrator doesn't run. */
export type ChosenModel = (ModelChoice & { label: string }) | null;

export type InvestigationsDialogOptions = {
  prompts?: PromptPort | null;
  doc: Document;
  host: HTMLElement;
  project: ProjectSummary;
  port: InvestigationsPort;
  model: ChosenModel;
  openBlock: (uuid: string) => void;
};

type ButtonText = { label: string; title: string };

/** The investigations of a project, and the form for a new one. Nothing goes to a model before "Start". */
class InvestigationsDialog {
  readonly #options: InvestigationsDialogOptions;
  readonly #modal: ModalDialog;
  readonly #form: InvestigationForm;
  readonly #list: HTMLElement;
  #isWorking = false;
  /** Counted for exactly what the form says now. */
  #isCounted = false;

  constructor(options: InvestigationsDialogOptions) {
    const { doc, host, project } = options;
    const title = INVESTIGATIONS_TEXT.title(project.name);
    this.#options = options;
    this.#modal = new ModalDialog({
      size: 'wide',
      ...{ document: doc, host, label: title, title, closeTitle: INVESTIGATIONS_TEXT.close },
      ...{ instanceKey: INVESTIGATIONS_KEY, onClose: closeMenu },
    });
    this.#list = createElement(doc, 'div', { className: INVESTIGATIONS_CLASS.list });
    this.#form = new InvestigationForm({
      doc,
      signal: this.#modal.lifecycleSignal,
      onChange: () => this.#edited(),
    });
  }

  open(): void {
    const { doc, model } = this.#options;
    const readBy = model ? INVESTIGATIONS_TEXT.model(model.label) : INVESTIGATIONS_TEXT.noModel;
    setChildren(this.#modal.body, [
      this.#hint(INVESTIGATIONS_TEXT.about),
      this.#options.prompts && promptButton(doc, this.#options.prompts, 'investigation'),
      this.#list,
      this.#form.root,
      createStatusLine(doc, readBy, model ? 'neutral' : 'bad'),
    ]);
    this.#renderActions();
    this.#modal.open();
    void this.#watch();
  }

  /** Draws the list again while one runs, and until the window closes. */
  async #watch(): Promise<void> {
    const { port, project, doc } = this.#options;
    if (this.#modal.isClosed) return;

    try {
      const investigations = await port.list(project.uuid);
      this.#renderList(investigations);

      if (investigations.some(({ state }) => state === 'running')) {
        const timer = setTimeout(() => void this.#watch(), REFRESH_MS);
        this.#modal.lifecycleSignal.addEventListener('abort', () => clearTimeout(timer), { once: true });
      }
    } catch (error) {
      setChildren(this.#list, [createStatusLine(doc, errorMessage(error, INVESTIGATIONS_TEXT.failed), 'bad')]);
    }
  }

  #renderList(investigations: readonly InvestigationSummary[]): void {
    setChildren(
      this.#list,
      investigations.map((investigation) => this.#item(investigation)),
    );
  }

  #item(investigation: InvestigationSummary): HTMLElement {
    const { doc, openBlock } = this.#options;
    const { uuid, question, problem } = investigation;
    return createElement(doc, 'div', {
      className: INVESTIGATIONS_CLASS.item,
      children: [
        createElement(doc, 'strong', { className: INVESTIGATIONS_CLASS.question, text: question }),
        createStatusLine(doc, stateText(investigation)),
        problem !== undefined && createStatusLine(doc, problem, 'bad'),
        createElement(doc, 'div', {
          className: INVESTIGATIONS_CLASS.buttons,
          children: [
            this.#button({ label: INVESTIGATIONS_TEXT.open, title: INVESTIGATIONS_TEXT.openTitle }, () => {
              this.#modal.close();
              openBlock(uuid);
            }),
            this.#changeButton(investigation),
          ],
        }),
      ],
    });
  }

  /** A finished one can go on too: the project may have new notes. */
  #changeButton({ uuid, state }: InvestigationSummary): HTMLButtonElement | null {
    const { port, model } = this.#options;

    if (state === 'running') {
      return this.#button({ label: INVESTIGATIONS_TEXT.stop, title: INVESTIGATIONS_TEXT.stopTitle }, () =>
        this.#run(INVESTIGATIONS_TEXT.loading, () => port.stop(uuid)),
      );
    }

    if (!model) return null;

    const text = { label: INVESTIGATIONS_TEXT.goOn, title: INVESTIGATIONS_TEXT.goOnTitle(model.label) };
    const choice = { provider: model.provider, model: model.model };
    return this.#button(text, () => this.#run(INVESTIGATIONS_TEXT.starting, () => port.goOn(uuid, choice)));
  }

  #button({ label, title }: ButtonText, onClick: () => unknown, className?: string): HTMLButtonElement {
    return createButton(this.#options.doc, {
      ...{ className: className ?? INVESTIGATIONS_CLASS.secondaryButton, label, title, onClick: () => void onClick() },
      signal: this.#modal.lifecycleSignal,
    });
  }

  #edited(): void {
    this.#isCounted = false;
    setChildren(this.#modal.notice, []);
    this.#renderActions();
  }

  /** First the size, then the start: the user should know what a run costs. */
  #renderActions(): void {
    const { model } = this.#options;
    const { draft } = this.#form;
    const isReady = model !== null && draft !== null && !this.#isWorking;
    const button = this.#isCounted
      ? this.#button(
          { label: INVESTIGATIONS_TEXT.start, title: INVESTIGATIONS_TEXT.startTitle },
          () => this.#start(),
          INVESTIGATIONS_CLASS.primaryButton,
        )
      : this.#button(
          { label: INVESTIGATIONS_TEXT.count, title: INVESTIGATIONS_TEXT.countTitle },
          () => this.#count(),
          INVESTIGATIONS_CLASS.primaryButton,
        );
    button.disabled = !isReady;
    setChildren(this.#modal.actions, [button]);
  }

  #request(draft: InvestigationDraft): InvestigationRequest | null {
    const { model } = this.#options;
    return model && { ...draft, choice: { provider: model.provider, model: model.model } };
  }

  async #count(): Promise<void> {
    const { port, project, doc } = this.#options;
    const { draft } = this.#form;
    const request = draft && this.#request(draft);
    if (!request) return;

    const asked = JSON.stringify(draft);
    await this.#work(INVESTIGATIONS_TEXT.counting, async () => {
      const { notes, tokens } = await port.estimate(project.uuid, request);
      // The user went on typing, so this is the size of something else.
      if (JSON.stringify(this.#form.draft) !== asked) return null;

      this.#isCounted = notes > 0;
      const text = notes > 0 ? INVESTIGATIONS_TEXT.counted(notes, tokens) : INVESTIGATIONS_TEXT.nothing;
      return createStatusLine(doc, text, notes > 0 ? 'neutral' : 'bad');
    });
  }

  async #start(): Promise<void> {
    const { port, project } = this.#options;
    const { draft } = this.#form;
    const request = draft && this.#request(draft);
    if (!request) return;

    await this.#run(INVESTIGATIONS_TEXT.starting, async () => {
      await port.start(project.uuid, request);
      this.#form.clear();
      this.#isCounted = false;
    });
  }

  /** Something that changes the list. */
  async #run(progress: string, change: () => Promise<unknown>): Promise<void> {
    await this.#work(progress, async () => {
      await change();
      void this.#watch();
      return null;
    });
  }

  async #work(progress: string, run: () => Promise<HTMLElement | null>): Promise<void> {
    if (this.#isWorking) return;

    const { doc } = this.#options;
    this.#isWorking = true;
    this.#renderActions();
    setChildren(this.#modal.notice, [createStatusLine(doc, progress)]);

    try {
      setChildren(this.#modal.notice, [await run()]);
    } catch (error) {
      setChildren(this.#modal.notice, [createStatusLine(doc, errorMessage(error, INVESTIGATIONS_TEXT.failed), 'bad')]);
    } finally {
      this.#isWorking = false;
      this.#renderActions();
    }
  }

  #hint(text: string): HTMLElement {
    return createElement(this.#options.doc, 'div', { className: INVESTIGATIONS_CLASS.hint, text });
  }
}

function stateText({ state, read, total, findings, model }: InvestigationSummary): string {
  const progress = total === 0 ? STATE_LABEL.waiting : STATE_LABEL.progress(read, total, findings);
  return [STATE_LABEL[state], progress, model].filter((part) => part !== undefined).join(' · ');
}

export function openInvestigationsDialog(options: InvestigationsDialogOptions): void {
  new InvestigationsDialog(options).open();
}

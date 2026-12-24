import type { ModelChoice } from '../../../../core/src/contracts/bridge-settings.ts';
import type {
  SummaryEstimate,
  SummaryRange,
  SummaryRequest,
  SummaryState,
} from '../../../../core/src/contracts/journal-summaries.ts';
import { errorMessage } from '../../../../core/src/shared/errors.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, setChildren } from '../../shared/dom/element.ts';
import { createStatusLine } from '../../shared/dom/status-line.ts';
import { ModalDialog } from '../../shared/modal-dialog/index.ts';
import { closeMenu } from '../../shared/popup-menu/index.ts';
import type { MenuRow } from '../../shared/popup-menu/index.ts';
import type { ChosenModel } from '../investigations-dialog/index.ts';
import { settingsChoice, settingsToggle } from '../settings-field.ts';
import {
  RANGE_LABEL,
  REFRESH_MS,
  SUMMARIES_CLASS,
  SUMMARIES_KEY,
  SUMMARIES_TEXT,
} from './journal-summaries-dialog-constants.ts';

const RANGES: readonly SummaryRange[] = ['quarter', 'year', 'all'];

export type JournalSummariesPort = {
  state: () => Promise<SummaryState>;
  estimate: (request: SummaryRequest) => Promise<SummaryEstimate>;
  start: (request: SummaryRequest) => Promise<SummaryState>;
  stop: () => Promise<SummaryState>;
  remove: () => Promise<SummaryState>;
  setDaily: (choice: ModelChoice | null) => Promise<SummaryState>;
};

export type JournalSummariesDialogOptions = {
  doc: Document;
  host: HTMLElement;
  port: JournalSummariesPort;
  model: ChosenModel;
  openBlock: (uuid: string) => void;
  onChange: (state: SummaryState) => void;
};

/** What waits for a second click, because one could be a mistake. */
type Question = { text: string; yes: string; title: string; act: () => Promise<SummaryState> };

/** Writes the summaries of the journal. The user sees the amount before anything goes to a model. */
class JournalSummariesDialog {
  readonly #options: JournalSummariesDialogOptions;
  readonly #modal: ModalDialog;
  readonly #state: HTMLElement;
  readonly #form: HTMLElement;
  readonly #notice: HTMLElement;
  #range: SummaryRange = 'quarter';
  #known: SummaryState | null = null;
  #isWorking = false;
  #question: Question | null = null;
  /** Counted for the range that is chosen now. */
  #isCounted = false;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: JournalSummariesDialogOptions) {
    const { doc, host } = options;
    const { title, close: closeTitle } = SUMMARIES_TEXT;
    this.#options = options;
    this.#modal = new ModalDialog({
      ...{ document: doc, host, label: title, title, closeTitle, instanceKey: SUMMARIES_KEY },
      onClose: () => {
        clearTimeout(this.#timer);
        closeMenu();
      },
    });
    this.#state = createElement(doc, 'div', {});
    this.#form = createElement(doc, 'div', { className: SUMMARIES_CLASS.form });
    this.#notice = createElement(doc, 'div', {});
  }

  open(): void {
    const { doc, model, port } = this.#options;
    const readBy = model ? SUMMARIES_TEXT.model(model.label) : SUMMARIES_TEXT.noModel;
    setChildren(this.#modal.body, [
      createElement(doc, 'div', { className: SUMMARIES_CLASS.hint, text: SUMMARIES_TEXT.about }),
      this.#state,
      this.#form,
      createStatusLine(doc, readBy, model ? 'neutral' : 'bad'),
      this.#notice,
    ]);
    setChildren(this.#state, [createStatusLine(doc, SUMMARIES_TEXT.loading)]);
    this.#modal.open();
    void this.#load(() => port.state());
  }

  /** While it writes, the state is read again until the window closes. */
  async #load(read: () => Promise<SummaryState>): Promise<void> {
    const { doc, port } = this.#options;
    clearTimeout(this.#timer);

    try {
      const state = await read();
      if (this.#modal.isClosed) return;

      this.#known = state;
      this.#options.onChange(state);
      this.#render(state);
      if (state.run) this.#timer = setTimeout(() => void this.#load(() => port.state()), REFRESH_MS);
    } catch (error) {
      setChildren(this.#notice, [createStatusLine(doc, errorMessage(error, SUMMARIES_TEXT.failed), 'bad')]);
    }
  }

  #render({ weeks, months, run, problem }: SummaryState): void {
    const { doc } = this.#options;
    setChildren(this.#state, [
      createStatusLine(doc, SUMMARIES_TEXT.written(weeks, months)),
      run && createStatusLine(doc, SUMMARIES_TEXT.running(run.done, run.total, run.model)),
      problem !== undefined && createStatusLine(doc, problem, 'bad'),
    ]);
    this.#renderForm();
    this.#renderActions();
  }

  #renderForm(): void {
    const { doc, model, port } = this.#options;
    const daily = this.#known?.daily ?? null;
    setChildren(this.#form, [
      settingsChoice(doc, {
        ...{ label: SUMMARIES_TEXT.range, hint: SUMMARIES_TEXT.rangeHint },
        ...{ shown: RANGE_LABEL[this.#range], value: this.#range, rows: () => this.#rangeRows() },
      }),
      (model !== null || daily !== null) &&
        settingsToggle(doc, {
          label: SUMMARIES_TEXT.daily,
          hint: daily ? SUMMARIES_TEXT.dailyBy(daily.model) : SUMMARIES_TEXT.dailyHint,
          isOn: daily !== null,
          signal: this.#modal.lifecycleSignal,
          onToggle: () => (daily ? void this.#load(() => port.setDaily(null)) : this.#askDaily()),
        }),
    ]);
  }

  #rangeRows(): MenuRow[] {
    return RANGES.map((range) => ({
      ...{ kind: 'item', label: RANGE_LABEL[range], value: range },
      pick: () => {
        this.#range = range;
        this.#isCounted = false;
        this.#question = null;
        setChildren(this.#notice, []);
        this.#renderForm();
        this.#renderActions();
      },
    }));
  }

  get #choice(): ModelChoice | null {
    const { model } = this.#options;
    return model && { provider: model.provider, model: model.model };
  }

  #askDaily(): void {
    const { model, port } = this.#options;
    if (!model) return;

    this.#ask({
      ...{ text: SUMMARIES_TEXT.dailyQuestion(model.label), yes: SUMMARIES_TEXT.dailyYes, title: SUMMARIES_TEXT.daily },
      act: () => port.setDaily(this.#choice),
    });
  }

  #ask(question: Question): void {
    this.#question = question;
    this.#isCounted = false;
    setChildren(this.#notice, [createStatusLine(this.#options.doc, question.text)]);
    this.#renderActions();
  }

  /** Answers the question, or drops it without `act`. */
  #answer(act?: Question['act']): void {
    this.#question = null;
    setChildren(this.#notice, []);
    if (act) void this.#load(act);
    else this.#renderActions();
  }

  async #stop(): Promise<void> {
    const { doc, port } = this.#options;
    await this.#load(() => port.stop());
    if (this.#known?.run === null) setChildren(this.#notice, [createStatusLine(doc, SUMMARIES_TEXT.stopped)]);
  }

  #renderActions(): void {
    const question = this.#question;

    if (question) {
      setChildren(this.#modal.actions, [
        this.#button(SUMMARIES_TEXT.cancel, SUMMARIES_TEXT.cancelTitle, () => this.#answer()),
        this.#button(question.yes, question.title, () => this.#answer(question.act)),
      ]);
      return;
    }

    const page = this.#known?.page ?? null;
    setChildren(this.#modal.actions, [
      page !== null && this.#button(SUMMARIES_TEXT.open, SUMMARIES_TEXT.open, () => this.#open(page)),
      this.#removeButton(),
      this.#known?.run
        ? this.#button(SUMMARIES_TEXT.stop, SUMMARIES_TEXT.stopTitle, () => void this.#stop())
        : this.#mainButton(),
    ]);
  }

  #removeButton(): HTMLButtonElement | null {
    const { port } = this.#options;
    if (!this.#known || this.#known.run || this.#known.weeks + this.#known.months === 0) return null;

    return this.#button(SUMMARIES_TEXT.remove, SUMMARIES_TEXT.removeTitle, () =>
      this.#ask({
        ...{ text: SUMMARIES_TEXT.removeQuestion, yes: SUMMARIES_TEXT.removeYes, title: SUMMARIES_TEXT.removeTitle },
        act: () => port.remove(),
      }),
    );
  }

  /** First the size, then the start: the user should know what a run costs. */
  #mainButton(): HTMLButtonElement {
    const button = this.#isCounted
      ? this.#button(SUMMARIES_TEXT.start, SUMMARIES_TEXT.startTitle, () => this.#start())
      : this.#button(SUMMARIES_TEXT.count, SUMMARIES_TEXT.countTitle, () => void this.#count());
    button.className = SUMMARIES_CLASS.primaryButton;
    button.disabled = this.#choice === null || this.#isWorking;
    return button;
  }

  #button(label: string, title: string, onClick: () => void): HTMLButtonElement {
    return createButton(this.#options.doc, {
      ...{ className: SUMMARIES_CLASS.secondaryButton, label, title, onClick },
      signal: this.#modal.lifecycleSignal,
    });
  }

  #open(page: string): void {
    this.#modal.close();
    this.#options.openBlock(page);
  }

  #start(): void {
    const choice = this.#choice;
    if (!choice) return;

    this.#isCounted = false;
    setChildren(this.#notice, []);
    void this.#load(() => this.#options.port.start({ range: this.#range, choice }));
  }

  async #count(): Promise<void> {
    const { doc, port } = this.#options;
    const choice = this.#choice;
    if (!choice || this.#isWorking) return;

    const range = this.#range;
    this.#isWorking = true;
    this.#renderActions();
    setChildren(this.#notice, [createStatusLine(doc, SUMMARIES_TEXT.counting)]);

    try {
      const { weeks, months, tokens } = await port.estimate({ range, choice });
      const isSame = range === this.#range;
      this.#isCounted = isSame && weeks + months > 0;
      const lines =
        weeks + months > 0
          ? [SUMMARIES_TEXT.counted(weeks, months, tokens), SUMMARIES_TEXT.sends(this.#options.model?.label ?? '')]
          : [SUMMARIES_TEXT.nothing];
      setChildren(this.#notice, isSame ? lines.map((line) => createStatusLine(doc, line)) : []);
    } catch (error) {
      setChildren(this.#notice, [createStatusLine(doc, errorMessage(error, SUMMARIES_TEXT.failed), 'bad')]);
    } finally {
      this.#isWorking = false;
      this.#renderActions();
    }
  }
}

export function openJournalSummariesDialog(options: JournalSummariesDialogOptions): void {
  new JournalSummariesDialog(options).open();
}

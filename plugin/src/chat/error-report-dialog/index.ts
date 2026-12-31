import { createButton, flashButtonLabel } from '../../shared/dom/buttons.ts';
import { copyText } from '../../shared/dom/clipboard.ts';
import { createElement, setChildren } from '../../shared/dom/element.ts';
import { PANEL_ROOT_SELECTOR } from '../../shared/dom/panel-root-constants.ts';
import { createStatusLine } from '../../shared/dom/status-line.ts';
import { errorLogView } from '../../shared/error-reports/index.ts';
import { ModalDialog } from '../../shared/modal-dialog/index.ts';
import { versionsText } from '../../shared/warning-log/index.ts';
import { settingsInput, settingsTextArea, stackedField } from '../settings-field.ts';
import {
  ERROR_REPORT_CLASS,
  ERROR_REPORT_COPIED_MS,
  ERROR_REPORT_DISCORD,
  ERROR_REPORT_FIELD,
  ERROR_REPORT_ISSUES_URL,
  ERROR_REPORT_KEY,
  ERROR_REPORT_TEXT,
} from './error-report-dialog-constants.ts';
import { reportText, whenText } from './report-text.ts';

export type ErrorReportOptions = {
  doc: Document;
  /** Opens a page in the user's browser. */
  openLink: (url: string) => void;
  /** When the error happened. */
  at: number;
};

/** The error log as text to copy, with the two things only the user knows and where to send it all. */
class ErrorReportDialog {
  readonly #options: ErrorReportOptions;
  readonly #modal: ModalDialog;
  readonly #when: HTMLInputElement;
  readonly #steps: HTMLTextAreaElement;
  readonly #log: HTMLTextAreaElement;
  readonly #copyButton: HTMLButtonElement;

  constructor(host: HTMLElement, options: ErrorReportOptions) {
    const { doc } = options;
    const { title, close, loading, copy } = ERROR_REPORT_TEXT;
    this.#options = options;
    this.#modal = new ModalDialog({
      size: 'wide',
      ...{ document: doc, host, label: title, title, closeTitle: close },
      dialogClassName: ERROR_REPORT_CLASS.dialog,
      instanceKey: ERROR_REPORT_KEY,
    });
    this.#when = settingsInput(doc, { ...ERROR_REPORT_FIELD.when, type: 'text' });
    this.#when.value = whenText(options.at);
    this.#steps = settingsTextArea(doc, ERROR_REPORT_FIELD.steps);
    this.#log = this.#createLog();
    setChildren(this.#modal.notice, [createStatusLine(doc, loading)]);
    this.#copyButton = createButton(doc, {
      ...{ className: ERROR_REPORT_CLASS.primaryButton, label: copy, signal: this.#modal.lifecycleSignal },
      disabled: true,
      onClick: () => void this.#copy(),
    });
    this.#render();
  }

  async open(): Promise<void> {
    this.#modal.open();
    const { log, hasOrchestratorLog } = await errorLogView();
    if (this.#modal.isClosed) return;

    const { empty, noOrchestrator } = ERROR_REPORT_TEXT;
    this.#log.value = log || empty;
    this.#log.scrollTop = this.#log.scrollHeight;
    this.#copyButton.disabled = false;
    setChildren(this.#modal.notice, [!hasOrchestratorLog && createStatusLine(this.#options.doc, noOrchestrator)]);
  }

  #createLog(): HTMLTextAreaElement {
    const { doc } = this.#options;
    const { label, rows } = ERROR_REPORT_FIELD.log;
    return createElement(doc, 'textarea', {
      className: ERROR_REPORT_CLASS.log,
      attributes: { rows, 'aria-label': label, readonly: true, wrap: 'off' },
    });
  }

  #render(): void {
    const { doc, openLink } = this.#options;
    const { about, discord, discordTitle, github, privacy } = ERROR_REPORT_TEXT;
    const signal = this.#modal.lifecycleSignal;
    const name = createButton(doc, {
      ...{ className: ERROR_REPORT_CLASS.inlineLink, label: discord, title: discordTitle, signal },
      onClick: () => void this.#copyName(name),
    });
    const issues = createButton(doc, {
      ...{ className: ERROR_REPORT_CLASS.inlineLink, label: github, title: ERROR_REPORT_ISSUES_URL, signal },
      onClick: () => openLink(ERROR_REPORT_ISSUES_URL),
    });
    setChildren(this.#modal.body, [
      createStatusLine(doc, about),
      createElement(doc, 'div', { children: [name] }),
      createElement(doc, 'div', { children: [issues] }),
      stackedField(doc, { label: ERROR_REPORT_FIELD.when.label, control: this.#when }),
      stackedField(doc, { label: ERROR_REPORT_FIELD.steps.label, control: this.#steps }),
      stackedField(doc, { label: ERROR_REPORT_FIELD.log.label, control: this.#log }),
      createStatusLine(doc, privacy),
    ]);
    setChildren(this.#modal.actions, [this.#copyButton]);
  }

  async #copyName(button: HTMLButtonElement): Promise<void> {
    const { copied, discord } = ERROR_REPORT_TEXT;
    if (!(await copyText(this.#options.doc, ERROR_REPORT_DISCORD))) return;

    flashButtonLabel(button, { label: copied, restoreLabel: discord, durationMs: ERROR_REPORT_COPIED_MS });
  }

  async #copy(): Promise<void> {
    const { copied, copy, copyFailed } = ERROR_REPORT_TEXT;
    const text = reportText({
      when: this.#when.value,
      steps: this.#steps.value,
      versions: versionsText(),
      log: this.#log.value,
    });

    if (await copyText(this.#options.doc, text)) {
      flashButtonLabel(this.#copyButton, { label: copied, restoreLabel: copy, durationMs: ERROR_REPORT_COPIED_MS });
      return;
    }

    setChildren(this.#modal.notice, [createStatusLine(this.#options.doc, copyFailed, 'bad')]);
    this.#log.select();
  }
}

/** "How to report", for the end of an error message. It opens over the panel the message is in. */
export function createReportLink(options: ErrorReportOptions): HTMLButtonElement {
  const { link, linkTitle } = ERROR_REPORT_TEXT;
  const button = createButton(options.doc, {
    ...{ className: ERROR_REPORT_CLASS.link, label: link, title: linkTitle, stopsPropagation: true },
    onClick: () => {
      const host = button.closest<HTMLElement>(PANEL_ROOT_SELECTOR);
      if (host) void new ErrorReportDialog(host, options).open();
    },
  });
  return button;
}

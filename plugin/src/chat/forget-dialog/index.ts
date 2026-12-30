import type { ForgetCopy, ForgetPreview } from '../../../../core/src/contracts/forget.ts';
import { errorMessage } from '../../../../core/src/shared/errors.ts';
import { truncate } from '../../../../core/src/shared/text-format.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement, setChildren } from '../../shared/dom/element.ts';
import { createStatusLine } from '../../shared/dom/status-line.ts';
import { ModalDialog } from '../../shared/modal-dialog/index.ts';
import { settingsToggle } from '../settings-field.ts';
import {
  FORGET_CLASS,
  FORGET_COPY,
  FORGET_KEY,
  FORGET_TEXT,
  MAX_FORGET_CHARACTERS,
} from './forget-dialog-constants.ts';

export type ForgetPort = {
  preview: (uuid: string) => Promise<ForgetPreview>;
  forget: (uuid: string, copies: readonly string[]) => Promise<unknown>;
};

export type ForgetDialogOptions = { doc: Document; host: HTMLElement; uuid: string; port: ForgetPort };

/** Shows what goes with a note and where else its words are kept. Nothing is removed before the click. */
class ForgetDialog {
  readonly #options: ForgetDialogOptions;
  readonly #modal: ModalDialog;
  readonly #chosen = new Set<string>();
  #isWorking = false;

  constructor(options: ForgetDialogOptions) {
    const { title } = FORGET_TEXT;
    this.#options = options;
    this.#modal = new ModalDialog({
      size: 'compact',
      ...{ document: options.doc, host: options.host, label: title, title },
      closeTitle: FORGET_TEXT.close,
      instanceKey: FORGET_KEY,
    });
  }

  async open(): Promise<void> {
    const { port, uuid } = this.#options;
    this.#say(FORGET_TEXT.loading);
    this.#modal.open();

    try {
      const preview = await port.preview(uuid);
      if (!this.#modal.isClosed) this.#render(preview);
    } catch (error) {
      if (!this.#modal.isClosed) this.#say(errorMessage(error, FORGET_TEXT.failed), 'bad');
    }
  }

  #say(text: string, tone: 'neutral' | 'good' | 'bad' = 'neutral'): void {
    setChildren(this.#modal.body, [createStatusLine(this.#options.doc, text, tone)]);
  }

  #render(preview: ForgetPreview): void {
    const { text, children, suggestions, findings, copies } = preview;
    const { doc } = this.#options;
    setChildren(this.#modal.body, [
      createElement(doc, 'div', { className: FORGET_CLASS.note, text: truncate(text, MAX_FORGET_CHARACTERS) }),
      this.#hint(FORGET_TEXT.goes(children, suggestions)),
      findings > 0 && this.#hint(FORGET_TEXT.findings(findings)),
      this.#hint(copies.length > 0 ? FORGET_TEXT.copies : FORGET_TEXT.noCopies),
      ...copies.map((copy) => this.#copyRow(copy, preview)),
      this.#hint(FORGET_TEXT.bin),
    ]);
    setChildren(this.#modal.actions, this.#buttons());
  }

  #copyRow({ id, kind, title = '' }: ForgetCopy, preview: ForgetPreview): HTMLElement {
    const { label, hint } = FORGET_COPY[kind];
    const isOn = this.#chosen.has(id);
    return settingsToggle(this.#options.doc, {
      ...{ label: label(title), hint, isOn, signal: this.#modal.lifecycleSignal },
      onToggle: () => {
        if (isOn) this.#chosen.delete(id);
        else this.#chosen.add(id);

        this.#render(preview);
      },
    });
  }

  #buttons(): HTMLButtonElement[] {
    const { doc } = this.#options;
    const signal = this.#modal.lifecycleSignal;
    return [
      createButton(doc, {
        ...{ className: FORGET_CLASS.secondaryButton, label: FORGET_TEXT.cancel, signal },
        onClick: () => this.#modal.close(),
      }),
      createButton(doc, {
        ...{
          className: FORGET_CLASS.primaryButton,
          label: FORGET_TEXT.confirm,
          title: FORGET_TEXT.confirmTitle,
          signal,
        },
        onClick: () => void this.#forget(),
      }),
    ];
  }

  async #forget(): Promise<void> {
    if (this.#isWorking) return;

    this.#isWorking = true;
    const { port, uuid } = this.#options;
    setChildren(this.#modal.actions, []);
    this.#say(FORGET_TEXT.working);

    try {
      await port.forget(uuid, [...this.#chosen]);
      if (!this.#modal.isClosed) this.#say(FORGET_TEXT.done, 'good');
    } catch (error) {
      if (!this.#modal.isClosed) this.#say(errorMessage(error, FORGET_TEXT.failed), 'bad');
    } finally {
      this.#isWorking = false;
    }
  }

  #hint(text: string): HTMLElement {
    return createElement(this.#options.doc, 'div', { className: FORGET_CLASS.text, text });
  }
}

export function openForgetDialog(options: ForgetDialogOptions): void {
  void new ForgetDialog(options).open();
}

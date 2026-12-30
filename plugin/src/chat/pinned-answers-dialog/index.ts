import { isFlagged } from '../../../../core/src/contracts/pinned-answers.ts';
import type {
  PinAction,
  PinFlag,
  PinnedAnswer,
  PinnedSentence,
} from '../../../../core/src/contracts/pinned-answers.ts';
import { errorMessage } from '../../../../core/src/shared/errors.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { classNames } from '../../shared/dom/class-names.ts';
import { createElement, setChildren } from '../../shared/dom/element.ts';
import { createStatusLine } from '../../shared/dom/status-line.ts';
import { ModalDialog } from '../../shared/modal-dialog/index.ts';
import { FLAG_TEXT, PINNED_CLASS, PINNED_KEY, PINNED_TEXT, REFRESH_MS } from './pinned-answers-dialog-constants.ts';

export type PinnedAnswersPort = {
  list: () => Promise<PinnedAnswer[]>;
  act: (id: string, action: PinAction) => Promise<PinnedAnswer[]>;
};

export type PinnedAnswersDialogOptions = {
  doc: Document;
  host: HTMLElement;
  port: PinnedAnswersPort;
  openBlock: (uuid: string) => void;
  /** Puts a question into the message box. */
  ask: (question: string) => void;
  /** The list changed, so what counts it can follow. */
  onChange: (pins: readonly PinnedAnswer[]) => void;
};

/** The pinned answers of the open graph. What needs a look comes first. */
class PinnedAnswersDialog {
  readonly #options: PinnedAnswersDialogOptions;
  readonly #modal: ModalDialog;
  readonly #list: HTMLElement;
  readonly #notice: HTMLElement;
  /** Shown with all their sentences. */
  readonly #whole = new Set<string>();
  #pins: readonly PinnedAnswer[] = [];
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: PinnedAnswersDialogOptions) {
    const { doc, host } = options;
    const { title, close: closeTitle } = PINNED_TEXT;
    this.#options = options;
    this.#modal = new ModalDialog({
      size: 'wide',
      ...{ document: doc, host, label: title, title, closeTitle, instanceKey: PINNED_KEY },
      onClose: () => clearTimeout(this.#timer),
    });
    this.#list = createElement(doc, 'div', { className: PINNED_CLASS.list });
    this.#notice = createElement(doc, 'div', {});
  }

  open(): void {
    const { doc, port } = this.#options;
    setChildren(this.#modal.body, [
      createElement(doc, 'div', { className: PINNED_CLASS.hint, text: PINNED_TEXT.about }),
      this.#notice,
      this.#list,
    ]);
    setChildren(this.#notice, [createStatusLine(doc, PINNED_TEXT.loading)]);
    this.#modal.open();
    void this.#load(() => port.list());
  }

  /** While one is checked, the list is read again until the window closes. */
  async #load(read: () => Promise<PinnedAnswer[]>): Promise<void> {
    const { doc, port, onChange } = this.#options;
    clearTimeout(this.#timer);

    try {
      const pins = await read();
      onChange(pins);
      if (this.#modal.isClosed) return;

      this.#pins = pins;
      setChildren(this.#notice, []);
      this.#render();

      if (pins.some(({ isChecking }) => isChecking)) {
        this.#timer = setTimeout(() => void this.#load(() => port.list()), REFRESH_MS);
      }
    } catch (error) {
      setChildren(this.#notice, [createStatusLine(doc, errorMessage(error, PINNED_TEXT.failed), 'bad')]);
    }
  }

  #render(): void {
    const { doc } = this.#options;
    const sorted = [...this.#pins].sort((first, second) => Number(isFlagged(second)) - Number(isFlagged(first)));
    setChildren(
      this.#list,
      sorted.length === 0 ? [createStatusLine(doc, PINNED_TEXT.empty)] : sorted.map((pin) => this.#item(pin)),
    );
  }

  #item(pin: PinnedAnswer): HTMLElement {
    const { doc } = this.#options;
    const { id, question, sentences, problem } = pin;
    const isWhole = this.#whole.has(id);
    const shown = isWhole ? sentences : sentences.filter(({ flags }) => flags.length > 0);
    return createElement(doc, 'section', {
      className: PINNED_CLASS.item,
      children: [
        createElement(doc, 'strong', {
          className: PINNED_CLASS.question,
          text: question === '' ? PINNED_TEXT.noQuestion : question,
        }),
        createStatusLine(doc, stateText(pin)),
        problem !== undefined && createStatusLine(doc, problem, 'bad'),
        ...shown.map((sentence) => this.#sentence(sentence)),
        this.#buttons(pin, isWhole),
      ],
    });
  }

  #sentence({ text, sources, flags }: PinnedSentence): HTMLElement {
    const { doc } = this.#options;
    return createElement(doc, 'div', {
      className: classNames(PINNED_CLASS.sentence, { [PINNED_CLASS.flagged]: flags.length > 0 }),
      children: [
        createElement(doc, 'span', { text }),
        ...sources.map((uuid, index) =>
          createButton(doc, {
            className: PINNED_CLASS.source,
            label: PINNED_TEXT.source(index + 1),
            title: PINNED_TEXT.sourceTitle,
            onClick: () => this.#openBlock(uuid),
          }),
        ),
        ...flags.map((flag) => this.#flag(flag)),
      ],
    });
  }

  #flag({ kind, note, why }: PinFlag): HTMLElement {
    const { doc } = this.#options;
    return createElement(doc, 'div', {
      className: PINNED_CLASS.flag,
      children: [
        createElement(doc, 'span', { text: why === undefined ? FLAG_TEXT[kind] : `${FLAG_TEXT[kind]} ${why}` }),
        kind !== 'gone' &&
          createButton(doc, {
            className: PINNED_CLASS.source,
            label: PINNED_TEXT.openNote,
            title: PINNED_TEXT.openNote,
            onClick: () => this.#openBlock(note),
          }),
      ],
    });
  }

  #buttons(pin: PinnedAnswer, isWhole: boolean): HTMLElement {
    const { doc, ask } = this.#options;
    const { id, question, isDaily, isChecking, model } = pin;
    const check = this.#button(PINNED_TEXT.check, PINNED_TEXT.checkTitle(model), () => this.#act(id, 'check'));
    check.disabled = isChecking;
    return createElement(doc, 'div', {
      className: PINNED_CLASS.buttons,
      children: [
        isFlagged(pin) && this.#button(PINNED_TEXT.accept, PINNED_TEXT.acceptTitle, () => this.#act(id, 'accept')),
        check,
        this.#button(isWhole ? PINNED_TEXT.showFlagged : PINNED_TEXT.showAll, '', () => this.#toggle(id)),
        question !== '' &&
          this.#button(PINNED_TEXT.ask, PINNED_TEXT.askTitle, () => {
            this.#modal.close();
            ask(question);
          }),
        this.#button(PINNED_TEXT.daily(isDaily), PINNED_TEXT.dailyTitle, () =>
          this.#act(id, isDaily ? 'stop-daily' : 'daily'),
        ),
        this.#button(PINNED_TEXT.remove, PINNED_TEXT.removeTitle, () => this.#act(id, 'remove')),
      ],
    });
  }

  #button(label: string, title: string, onClick: () => void): HTMLButtonElement {
    return createButton(this.#options.doc, {
      ...{ className: PINNED_CLASS.button, label, title: title === '' ? label : title, onClick },
    });
  }

  #act(id: string, action: PinAction): void {
    void this.#load(() => this.#options.port.act(id, action));
  }

  #toggle(id: string): void {
    if (!this.#whole.delete(id)) this.#whole.add(id);

    this.#render();
  }

  #openBlock(uuid: string): void {
    this.#modal.close();
    this.#options.openBlock(uuid);
  }
}

function stateText({ sentences, isChecking, checkedAt }: PinnedAnswer): string {
  const count = sentences.filter(({ flags }) => flags.length > 0).length;
  const checked =
    checkedAt === null ? PINNED_TEXT.notChecked : PINNED_TEXT.checked(new Date(checkedAt).toLocaleDateString('en-US'));
  return [count > 0 && PINNED_TEXT.flagged(count), isChecking ? PINNED_TEXT.checking : checked]
    .filter((part) => part !== false)
    .join(' · ');
}

export function openPinnedAnswersDialog(options: PinnedAnswersDialogOptions): void {
  new PinnedAnswersDialog(options).open();
}

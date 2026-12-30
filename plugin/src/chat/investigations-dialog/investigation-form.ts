import {
  MAX_INVESTIGATION_QUESTION_CHARACTERS,
  MAX_INVESTIGATION_WORDS_CHARACTERS,
} from '../../../../core/src/contracts/investigations.ts';
import type { InvestigationRequest, InvestigationScope } from '../../../../core/src/contracts/investigations.ts';
import { createElement, DOM_ATTRIBUTE, setChildren } from '../../shared/dom/element.ts';
import { settingsChoice } from '../settings-field.ts';
import {
  INVESTIGATIONS_CLASS,
  INVESTIGATIONS_TEXT,
  LIMIT_CHOICES,
  limitLabel,
  QUESTION_ROWS,
  SCOPE_CHOICE,
} from './investigations-dialog-constants.ts';

export type InvestigationDraft = Omit<InvestigationRequest, 'choice'>;
type FormOptions = { doc: Document; signal: AbortSignal; onChange: () => void };

const SCOPES = Object.entries(SCOPE_CHOICE) as [InvestigationScope, string][];

/** The question and what to read for it. The boxes keep their text while the window around them is drawn again. */
export class InvestigationForm {
  readonly root: HTMLElement;
  readonly #options: FormOptions;
  readonly #question: HTMLTextAreaElement;
  readonly #words: HTMLInputElement;
  readonly #choices: HTMLElement;
  #scope: InvestigationScope = 'project';
  #limit = 0;

  constructor(options: FormOptions) {
    const { doc, signal, onChange } = options;
    this.#options = options;
    this.#question = createElement(doc, 'textarea', {
      className: INVESTIGATIONS_CLASS.textArea,
      attributes: {
        rows: QUESTION_ROWS,
        maxlength: MAX_INVESTIGATION_QUESTION_CHARACTERS,
        placeholder: INVESTIGATIONS_TEXT.questionPlaceholder,
        [DOM_ATTRIBUTE.ariaLabel]: INVESTIGATIONS_TEXT.question,
      },
    });
    this.#words = createElement(doc, 'input', {
      className: INVESTIGATIONS_CLASS.input,
      attributes: {
        maxlength: MAX_INVESTIGATION_WORDS_CHARACTERS,
        placeholder: INVESTIGATIONS_TEXT.wordsPlaceholder,
        [DOM_ATTRIBUTE.ariaLabel]: INVESTIGATIONS_TEXT.words,
      },
    });
    for (const box of [this.#question, this.#words]) box.addEventListener('input', onChange, { signal });

    this.#choices = createElement(doc, 'div', { className: INVESTIGATIONS_CLASS.form });
    this.root = createElement(doc, 'div', {
      className: INVESTIGATIONS_CLASS.form,
      children: [
        this.#examples(),
        this.#field(INVESTIGATIONS_TEXT.question, this.#question),
        this.#field(INVESTIGATIONS_TEXT.words, this.#words),
        this.#choices,
      ],
    });
    this.#renderChoices();
  }

  /** Null while something that it needs is missing. */
  get draft(): InvestigationDraft | null {
    const [question, words] = [this.#question.value.trim(), this.#words.value.trim()];
    if (question === '') return null;

    return { question, words, scope: this.#scope, ...(this.#limit > 0 ? { maxNotes: this.#limit } : {}) };
  }

  clear(): void {
    this.#question.value = '';
    this.#words.value = '';
  }

  #examples(): HTMLElement {
    const { doc } = this.#options;
    const items = INVESTIGATIONS_TEXT.questions.map((text) => createElement(doc, 'li', { text }));
    return createElement(doc, 'details', {
      className: INVESTIGATIONS_CLASS.examples,
      children: [
        createElement(doc, 'summary', { text: INVESTIGATIONS_TEXT.examples }),
        createElement(doc, 'ul', { children: items }),
      ],
    });
  }

  #field(label: string, control: HTMLElement): HTMLElement {
    const { doc } = this.#options;
    return createElement(doc, 'div', {
      className: INVESTIGATIONS_CLASS.stackedField,
      children: [createElement(doc, 'div', { className: INVESTIGATIONS_CLASS.fieldTitle, text: label }), control],
    });
  }

  #renderChoices(): void {
    const { doc } = this.#options;
    setChildren(this.#choices, [
      settingsChoice(doc, {
        ...{ label: INVESTIGATIONS_TEXT.scope, hint: INVESTIGATIONS_TEXT.scopeHint },
        ...{ shown: SCOPE_CHOICE[this.#scope], value: this.#scope },
        rows: () =>
          SCOPES.map(([scope, label]) => ({
            ...{ kind: 'item', label, checked: scope === this.#scope },
            pick: () => this.#change(() => (this.#scope = scope)),
          })),
      }),
      settingsChoice(doc, {
        ...{ label: INVESTIGATIONS_TEXT.limit, hint: INVESTIGATIONS_TEXT.limitHint },
        ...{ shown: limitLabel(this.#limit), value: String(this.#limit) },
        rows: () =>
          LIMIT_CHOICES.map((limit) => ({
            ...{ kind: 'item', label: limitLabel(limit), checked: limit === this.#limit },
            pick: () => this.#change(() => (this.#limit = limit)),
          })),
      }),
    ]);
  }

  #change(apply: () => void): void {
    apply();
    this.#renderChoices();
    this.#options.onChange();
  }
}

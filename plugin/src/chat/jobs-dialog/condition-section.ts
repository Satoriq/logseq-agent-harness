import { MAX_CONDITION_CHARS } from '../../../../core/src/jobs/condition/condition-constants.ts';
import { conditionProblem } from '../../../../core/src/jobs/condition/index.ts';
import { MAX_TRIGGER_WORDS_CHARS } from '../../../../core/src/jobs/trigger-constants.ts';
import type { CodeRule } from '../../../../core/src/jobs/trigger-rule.ts';
import { errorMessage } from '../../../../core/src/shared/errors.ts';
import type { OpenPage } from '../../contracts/plugin-contracts.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement } from '../../shared/dom/element.ts';
import { createStatusLine } from '../../shared/dom/status-line.ts';
import type { StatusMessage } from '../../shared/dom/status-line.ts';
import { settingsTextArea, stackedField } from '../settings-field.ts';
import { choiceField, listen } from './form-fields.ts';
import type { FormContext } from './form-fields.ts';
import type { JobDraft } from './job-draft.ts';
import { CODE_ROWS, JOB_FORM_TEXT, JOBS_CLASS, SCOPE_CHOICE, trialText, WORDS_ROWS } from './jobs-dialog-constants.ts';
import type { JobsPort } from './types.ts';

/** The part of the form for a condition of the user's own: a model writes it from words, and the user can change it. */

type ConditionToolsOptions = {
  port: Pick<JobsPort, 'readTrigger' | 'tryCondition'>;
  draft: JobDraft;
  page: OpenPage | null;
  /** Draws the form again. */
  render: () => void;
};

/** What a model wrote and what a trial said, which are not part of the job. */
export class ConditionTools {
  readonly page: OpenPage | null;
  wordsMessage: StatusMessage | null = null;
  trialMessage: StatusMessage | null = null;
  isBusy = false;
  readonly #options: ConditionToolsOptions;

  constructor(options: ConditionToolsOptions) {
    this.#options = options;
    this.page = options.page;
  }

  /** Writes the condition from the words, or changes the one that is there. */
  async write(): Promise<void> {
    const { port, draft } = this.#options;
    const { model, words, rule } = draft;

    if (!model) {
      this.wordsMessage = { text: JOB_FORM_TEXT.needsModel, tone: 'bad' };
      this.#options.render();
      return;
    }

    this.trialMessage = null;
    await this.#work('wordsMessage', JOB_FORM_TEXT.reading, async () => {
      const answer = await port.readTrigger(words, model, usable(rule));
      if ('reason' in answer) return { text: answer.reason, tone: 'bad' };

      Object.assign(draft, { rule: answer.rule, words: '' });
      return null;
    });
  }

  async try(rule: CodeRule): Promise<void> {
    const { page } = this;
    if (!page) return;

    await this.#work('trialMessage', JOB_FORM_TEXT.trying, async () => {
      const trial = await this.#options.port.tryCondition(rule, page.uuid);
      return { text: trialText(trial, rule.per), tone: trial.count > 0 ? 'good' : 'neutral' };
    });
  }

  async #work(
    place: 'wordsMessage' | 'trialMessage',
    busyText: string,
    work: () => Promise<StatusMessage | null>,
  ): Promise<void> {
    this.isBusy = true;
    this[place] = { text: busyText, tone: 'neutral' };
    this.#options.render();
    this[place] = await work().catch((error: unknown) => ({
      ...{ text: errorMessage(error, JOB_FORM_TEXT.readFailed), tone: 'bad' as const },
    }));
    this.isBusy = false;
    this.#options.render();
  }
}

/** The condition that new words change. One that does not work is written anew. */
function usable(rule: JobDraft['rule']): CodeRule | undefined {
  return rule.on === 'code' && conditionProblem(rule.code) === null ? rule : undefined;
}

export function wordsField(form: FormContext, tools: ConditionTools): HTMLElement {
  const { doc, draft, typed, signal } = form;
  const hasCode = usable(draft.rule) !== undefined;
  const box = settingsTextArea(doc, {
    ...{ label: JOB_FORM_TEXT.words, maxLength: MAX_TRIGGER_WORDS_CHARS, rows: WORDS_ROWS },
    placeholder: hasCode ? JOB_FORM_TEXT.changeWordsPlaceholder : JOB_FORM_TEXT.wordsPlaceholder,
  });
  box.value = draft.words;
  const button = createButton(doc, {
    ...{ className: JOBS_CLASS.secondaryButton, disabled: tools.isBusy || draft.words.trim() === '', signal },
    label: hasCode ? JOB_FORM_TEXT.changeWords : JOB_FORM_TEXT.readWords,
    title: hasCode ? JOB_FORM_TEXT.changeWordsTitle : JOB_FORM_TEXT.readWordsTitle,
    onClick: () => void tools.write(),
  });
  listen(form, box, (words) => {
    button.disabled = tools.isBusy || words.trim() === '';
    typed({ words });
  });
  return stackedField(doc, {
    label: JOB_FORM_TEXT.words,
    control: inline(doc, [box, button, messageLine(doc, tools.wordsMessage)]),
  });
}

export function codeFields(
  form: FormContext,
  { rule, tools }: { rule: CodeRule; tools: ConditionTools },
): HTMLElement[] {
  const { doc, change, typed, draft } = form;
  const box = settingsTextArea(doc, {
    ...{ label: JOB_FORM_TEXT.code, placeholder: JOB_FORM_TEXT.codePlaceholder },
    ...{ maxLength: MAX_CONDITION_CHARS, rows: Math.max(CODE_ROWS, rule.code.split('\n').length) },
  });
  box.className = JOBS_CLASS.code;
  box.value = rule.code;
  const button = tryButton(form, tools);
  listen(form, box, (code) => {
    // The sentence was about the code as it was.
    const changed: CodeRule = { ...rule, per: currentScope(draft, rule), code, about: '' };
    typed({ rule: changed });
    button.disabled = !canTry(tools, changed);
  });
  return [
    stackedField(doc, {
      ...{ label: JOB_FORM_TEXT.code, hint: JOB_FORM_TEXT.codeHint },
      control: inline(doc, [box, button, messageLine(doc, tools.trialMessage)]),
    }),
    choiceField(form, {
      ...{ label: JOB_FORM_TEXT.per, value: rule.per, labels: SCOPE_CHOICE },
      pick: (per) => change({ rule: draft.rule.on === 'code' ? { ...draft.rule, per } : rule }),
    }),
  ];
}

function currentScope({ rule }: JobDraft, { per }: CodeRule): CodeRule['per'] {
  return rule.on === 'code' ? rule.per : per;
}

function canTry({ isBusy, page }: ConditionTools, rule: CodeRule): boolean {
  return !isBusy && page !== null && usable(rule) !== undefined;
}

function tryButton({ doc, draft, signal }: FormContext, tools: ConditionTools): HTMLButtonElement {
  const { page } = tools;
  return createButton(doc, {
    ...{ className: JOBS_CLASS.secondaryButton, title: JOB_FORM_TEXT.tryCodeTitle, signal },
    label: page ? JOB_FORM_TEXT.tryCode(page.title) : JOB_FORM_TEXT.tryNoPage,
    disabled: draft.rule.on !== 'code' || !canTry(tools, draft.rule),
    onClick: () => {
      if (draft.rule.on === 'code') void tools.try(draft.rule);
    },
  });
}

function messageLine(doc: Document, message: StatusMessage | null): HTMLElement | null {
  return message && createStatusLine(doc, message.text, message.tone);
}

function inline(doc: Document, children: (HTMLElement | null)[]): HTMLElement {
  return createElement(doc, 'div', { className: JOBS_CLASS.inline, children });
}

import { MAX_CONDITION_CHARS } from '../../../../core/src/jobs/condition/condition-constants.ts';
import { conditionProblem } from '../../../../core/src/jobs/condition/index.ts';
import { MAX_TRIGGER_WORDS_CHARS } from '../../../../core/src/jobs/trigger-constants.ts';
import type { CodeRule } from '../../../../core/src/jobs/trigger-rule.ts';
import { errorMessage } from '../../../../core/src/shared/errors.ts';
import type { OpenPage } from '../../contracts/plugin-contracts.ts';
import type { ModelChoice } from '../../shared/popup-menu/index.ts';
import { createButton } from '../../shared/dom/buttons.ts';
import { createElement } from '../../shared/dom/element.ts';
import { createStatusLine } from '../../shared/dom/status-line.ts';
import type { StatusMessage } from '../../shared/dom/status-line.ts';
import { settingsTextArea, stackedField } from '../settings-field.ts';
import { choiceField, listen } from './form-fields.ts';
import type { FormContext } from './form-fields.ts';
import type { JobDraft } from './job-draft.ts';
import {
  CODE_ROWS,
  JOB_FORM_TEXT,
  JOBS_CLASS,
  SCOPE_CHOICE,
  SCOPE_HINT,
  trialText,
  WORDS_ROWS,
} from './jobs-dialog-constants.ts';
import type { JobsPort } from './types.ts';

type ConditionToolsOptions = {
  port: Pick<JobsPort, 'readTrigger' | 'tryCondition'>;
  draft: JobDraft;
  signal: AbortSignal;
  page: OpenPage | null;
  writer: () => { choice: ModelChoice; name: string } | null;
  render: () => void;
};

/** Generation and preview are for a particular draft. Edits invalidate even a reply still on its way. */
export class ConditionTools {
  readonly page: OpenPage | null;
  message: StatusMessage | null = null;
  isCodeOpen: boolean;
  isBusy = false;
  #revision = 0;
  readonly #options: ConditionToolsOptions;

  constructor(options: ConditionToolsOptions) {
    this.#options = options;
    this.page = options.page;
    const { rule } = options.draft;
    this.isCodeOpen = rule.on === 'code' && !rule.about && !!rule.code;
  }

  get writerName(): string {
    return this.#options.writer()?.name ?? '';
  }

  reset(): void {
    this.#revision += 1;
    this.isBusy = false;
    this.message = null;
  }

  async write(): Promise<void> {
    const { port, draft, writer } = this.#options;
    const model = writer()?.choice;
    if (!model || !draft.words.trim()) return;

    const current = usable(draft);
    await this.#work(JOB_FORM_TEXT.reading, JOB_FORM_TEXT.readFailed, async () => {
      const answer = await port.readTrigger(draft.words, model, current);
      return 'reason' in answer ? { text: answer.reason, tone: 'bad' } : answer.rule;
    });
  }

  async try(): Promise<void> {
    const { page } = this;
    const { draft, port } = this.#options;
    const rule = usable(draft);
    if (!page || !rule || draft.words.trim()) return;

    await this.#work(JOB_FORM_TEXT.trying, JOB_FORM_TEXT.trialFailed, async () => {
      const trial = await port.tryCondition(rule, page.uuid);
      return { text: trialText(trial, rule.per), tone: trial.count > 0 ? 'good' : 'neutral' };
    });
  }

  async #work(busy: string, failure: string, work: () => Promise<StatusMessage | CodeRule>): Promise<void> {
    const { draft, render, signal } = this.#options;
    const revision = this.#revision;
    this.isBusy = true;
    this.message = { text: busy, tone: 'neutral' };
    render();
    const result = await work().catch((error: unknown): StatusMessage => ({
      text: errorMessage(error, failure),
      tone: 'bad',
    }));
    if (signal.aborted || revision !== this.#revision) return;

    this.isBusy = false;
    if ('code' in result) {
      Object.assign(draft, { rule: result, words: '' });
      this.isCodeOpen = !result.about;
      this.message = null;
    } else this.message = result;

    render();
  }
}

function usable({ rule }: JobDraft): CodeRule | undefined {
  return rule.on === 'code' && conditionProblem(rule.code) === null ? rule : undefined;
}

export function conditionFields(form: FormContext, tools: ConditionTools): HTMLElement[] {
  const { doc, draft, signal } = form;
  const { rule } = draft;
  if (rule.on !== 'code') return [];

  const { message, page, writerName } = tools;
  const feedback = createStatusLine(doc, message?.text ?? '', message?.tone);
  feedback.hidden = !message;
  const generate = createButton(doc, {
    className: JOBS_CLASS.generateButton,
    label: JOB_FORM_TEXT.readWords,
    signal,
    onClick: () => void tools.write(),
  });
  const test = createButton(doc, {
    className: JOBS_CLASS.secondaryButton,
    signal,
    title: JOB_FORM_TEXT.tryCodeTitle,
    label: page ? JOB_FORM_TEXT.tryCode(page.title) : JOB_FORM_TEXT.tryNoPage,
    onClick: () => void tools.try(),
  });

  const sync = (): void => {
    const hasRule = !!usable(draft);
    const hasWords = !!draft.words.trim();
    generate.textContent = hasRule ? JOB_FORM_TEXT.updateRule : JOB_FORM_TEXT.readWords;
    generate.disabled = tools.isBusy || !hasWords || !writerName;
    test.disabled = tools.isBusy || !page || !hasRule || hasWords;
  };

  sync();

  const edit = (patch: Partial<JobDraft>): void => {
    tools.reset();
    feedback.hidden = true;
    feedback.replaceChildren();
    form.typed(patch);
    sync();
  };

  const showTest = !!rule.code || tools.isCodeOpen;
  const actions = createElement(doc, 'div', {
    className: JOBS_CLASS.ruleActions,
    children: [showTest && test, codeToggle(form, tools)],
  });
  const words = wordsField(form, { generate, writerName, edit });
  const code = tools.isCodeOpen ? codeFields(form, rule, edit) : [];
  return showTest ? [actions, feedback, ...code, words] : [words, feedback, actions];
}

type Edit = (patch: Partial<JobDraft>) => void;

function wordsField(
  form: FormContext,
  options: { generate: HTMLElement; writerName: string; edit: Edit },
): HTMLElement {
  const { doc, draft } = form;
  const { generate, writerName, edit } = options;
  const update = !!usable(draft);
  const label = update ? JOB_FORM_TEXT.changeWords : JOB_FORM_TEXT.words;
  const box = settingsTextArea(doc, {
    ...{ label, maxLength: MAX_TRIGGER_WORDS_CHARS, rows: WORDS_ROWS },
    placeholder: update ? JOB_FORM_TEXT.changeWordsPlaceholder : JOB_FORM_TEXT.wordsPlaceholder,
  });
  box.value = draft.words;
  listen(form, box, (words) => edit({ words }));
  return stackedField(doc, {
    label,
    control: createElement(doc, 'div', { className: JOBS_CLASS.inline, children: [box, generate] }),
    hint: writerName ? JOB_FORM_TEXT.writerHint(writerName) : JOB_FORM_TEXT.needsModel,
  });
}

function codeToggle({ doc, signal, change, draft }: FormContext, condition: ConditionTools): HTMLElement {
  const tools = condition;
  const open = draft.rule.on === 'code' && draft.rule.code ? JOB_FORM_TEXT.editCode : JOB_FORM_TEXT.writeCode;
  const toggle = createButton(doc, {
    className: JOBS_CLASS.linkButton,
    signal,
    label: tools.isCodeOpen ? JOB_FORM_TEXT.hideCode : open,
    onClick: () => {
      tools.isCodeOpen = !tools.isCodeOpen;
      change({});
    },
  });
  toggle.ariaExpanded = String(tools.isCodeOpen);
  return toggle;
}

function codeFields(form: FormContext, rule: CodeRule, edit: Edit): HTMLElement[] {
  const { doc, change, draft } = form;
  const box = settingsTextArea(doc, {
    ...{ label: JOB_FORM_TEXT.code, placeholder: JOB_FORM_TEXT.codePlaceholder },
    ...{ maxLength: MAX_CONDITION_CHARS, rows: Math.max(CODE_ROWS, rule.code.split('\n').length) },
  });
  box.className = JOBS_CLASS.code;
  box.value = rule.code;
  listen(form, box, (code) => edit({ rule: { ...rule, code, about: '' } }));
  return [
    stackedField(doc, { label: JOB_FORM_TEXT.code, hint: JOB_FORM_TEXT.codeHint, control: box }),
    choiceField(form, {
      ...{ label: JOB_FORM_TEXT.per, hint: SCOPE_HINT[rule.per], value: rule.per, labels: SCOPE_CHOICE },
      pick: (per) => {
        if (draft.rule.on === 'code' && per !== draft.rule.per) change({ rule: { ...draft.rule, per, about: '' } });
      },
    }),
  ];
}

import type { ProjectSummary } from '../../../../core/src/contracts/projects.ts';
import { JOB_CHECK_SECONDS, JOB_LIMIT, JOB_PLACES } from '../../../../core/src/contracts/scheduled-jobs.ts';
import { MAX_PAGE_TITLE_CHARS } from '../../../../core/src/shared/text-limits.ts';
import type { OpenPage, ProviderInfo } from '../../contracts/plugin-contracts.ts';
import { createElement, setChildren } from '../../shared/dom/element.ts';
import { keepFocus } from '../../shared/dom/keep-focus.ts';
import { createStatusLine, statusLineClassName } from '../../shared/dom/status-line.ts';
import type { MenuRow, ModelChoice } from '../../shared/popup-menu/index.ts';
import { settingsChoice, settingsTextArea, stackedField } from '../settings-field.ts';
import { ConditionTools } from './condition-section.ts';
import { choiceField, dailyLimitField, listen, section, textField, toggleField } from './form-fields.ts';
import type { FormContext } from './form-fields.ts';
import { DEFAULT_RUNS_PER_DAY, ruleScope } from './job-draft.ts';
import type { JobDraft } from './job-draft.ts';
import { JOB_TEMPLATES } from './job-templates-constants.ts';
import {
  ASK_FOR_ALL,
  INSTRUCTION_ROWS,
  JOB_FORM_TEXT,
  JOBS_CLASS,
  PLACE_CHOICE,
  SOURCE_CHOICE,
} from './jobs-dialog-constants.ts';
import { allowFields } from './allow-section.ts';
import { defaultCloudModel, findModel, modelFields } from './model-fields.ts';
import { startFields, startMessage } from './start-section.ts';
import type { JobsPort } from './types.ts';

const CHECK_CHOICES = {
  auto: 'Automatic',
  '1': '1 second',
  '5': '5 seconds',
  '15': '15 seconds',
  '30': '30 seconds',
  '60': '1 minute',
  '300': '5 minutes',
  '900': '15 minutes',
  '1800': '30 minutes',
  '3600': '1 hour',
} as const;

export type JobFormOptions = {
  doc: Document;
  scroller: HTMLElement;
  signal: AbortSignal;
  port: Pick<JobsPort, 'readTrigger' | 'tryCondition'>;
  /** The page open in Logseq, to try a condition on. */
  page: OpenPage | null;
  providers: readonly ProviderInfo[];
  /** What a new chat would use. */
  defaultModel: ModelChoice;
  draft: JobDraft;
  isNew: boolean;
  /** Something changed, so what was said about the form may be true no more. */
  onEdit: () => void;
};

/**
 * Everything about one job. What is typed goes into the draft at once, and a choice draws the form again from the
 * draft, so the form has no state of its own beside it.
 */
export class JobForm {
  readonly root: HTMLElement;
  readonly #options: JobFormOptions;
  readonly #context: FormContext;
  readonly #startLine: HTMLElement;
  readonly #condition: ConditionTools;
  #projects: readonly ProjectSummary[] = [];

  constructor(options: JobFormOptions) {
    const { doc, signal, draft, port, page, onEdit } = options;
    this.#options = options;
    this.root = createElement(doc, 'div', { className: JOBS_CLASS.form });
    this.#startLine = createElement(doc, 'div', {});
    this.#context = {
      ...{ doc, signal, draft },
      change: (patch) => {
        if (patch.rule || patch.startOn) this.#condition.reset();

        Object.assign(draft, patch);
        onEdit();
        this.#render();
      },
      typed: (patch) => {
        Object.assign(draft, patch);
        onEdit();
        this.#renderStartLine();
      },
    };
    this.#condition = new ConditionTools({
      ...{ port, page, draft, signal, writer: () => this.#conditionWriter() },
      render: () => {
        if (signal.aborted) return;

        onEdit();
        this.#render();
      },
    });
    this.#render();
  }

  /** The projects are read after the form is on screen. */
  showProjects(projects: readonly ProjectSummary[]): void {
    this.#projects = projects;
    if (projects.length > 0) this.#render();
  }

  // ---------- drawing ----------

  #render(): void {
    const { doc, scroller, isNew, providers, draft } = this.#options;
    // Moving the start message into the new form briefly shortens the scrollable content.
    const { scrollTop } = scroller;
    const canSearchWeb = findModel(providers, draft.model)?.provider.webSearch === true;
    this.#renderStartLine();
    keepFocus(this.root, () =>
      setChildren(this.root, [
        isNew && this.#templateField(),
        section(doc, JOB_FORM_TEXT.what, this.#whatFields()),
        section(doc, JOB_FORM_TEXT.when, startFields(this.#context, this.#condition, this.#startLine)),
        section(doc, JOB_FORM_TEXT.how, this.#howFields()),
        section(doc, JOB_FORM_TEXT.allow, allowFields(this.#context, canSearchWeb)),
        section(doc, JOB_FORM_TEXT.limits, this.#limitFields()),
      ]),
    );
    scroller.scrollTop = scrollTop;
  }

  #renderStartLine(): void {
    const { text, tone } = startMessage(this.#context.draft, Date.now());
    this.#startLine.textContent = text;
    this.#startLine.hidden = text === '';
    this.#startLine.className = `${JOBS_CLASS.startLine} ${statusLineClassName(tone)}`;
  }

  #templateField(): HTMLElement {
    const { change } = this.#context;
    return settingsChoice(this.#options.doc, {
      ...{ label: JOB_FORM_TEXT.template, hint: JOB_FORM_TEXT.templateHint },
      ...{ shown: JOB_FORM_TEXT.noTemplate, value: '' },
      rows: () =>
        JOB_TEMPLATES.map(({ label, about, draft }): MenuRow => ({
          ...{ kind: 'item', label, title: about, value: label },
          pick: () => {
            this.#condition.isCodeOpen = false;
            change({ allow: ASK_FOR_ALL, sourceFrom: 'nothing', onlyAfterChanges: false, waitMinutes: 0, ...draft });
          },
        })),
    });
  }

  #whatFields(): HTMLElement[] {
    const { doc, draft, typed } = this.#context;
    const instructions = settingsTextArea(doc, {
      ...{ label: JOB_FORM_TEXT.instructions, placeholder: JOB_FORM_TEXT.instructionsPlaceholder },
      ...{ maxLength: JOB_LIMIT.instructionChars, rows: INSTRUCTION_ROWS },
    });
    instructions.value = draft.instructions;
    listen(this.#context, instructions, (value) => typed({ instructions: value }));
    return [
      textField(this.#context, {
        ...{ label: JOB_FORM_TEXT.name, placeholder: JOB_FORM_TEXT.namePlaceholder },
        ...{ value: draft.name, maxLength: JOB_LIMIT.nameChars },
        onInput: (name) => typed({ name }),
      }),
      stackedField(doc, { label: JOB_FORM_TEXT.instructions, control: instructions }),
    ];
  }

  /** Without a cloud model, that of the job. */
  #conditionWriter(): { choice: ModelChoice; name: string } | null {
    const { providers, defaultModel, draft } = this.#options;
    const choice = defaultCloudModel(providers, defaultModel) ?? draft.model;
    const found = findModel(providers, choice);
    return choice && found && { choice, name: found.model.label };
  }

  #howFields(): (HTMLElement | null | false)[] {
    const { draft, change } = this.#context;
    const { place } = draft;
    const scope = ruleScope(draft);
    const labels = scope === 'page' ? { ...PLACE_CHOICE, note: JOB_FORM_TEXT.onPage } : PLACE_CHOICE;
    return [
      ...this.#modelFields(),
      choiceField(this.#context, {
        ...{ label: JOB_FORM_TEXT.place, value: place, labels },
        offered: JOB_PLACES.filter((value) => value !== 'note' || scope !== null),
        pick: (value) => change({ place: value }),
      }),
      ...this.#sourceFields(scope),
      this.#projects.length > 0 && this.#projectField(),
    ];
  }

  #modelFields(): (HTMLElement | null)[] {
    const { doc, providers } = this.#options;
    const { draft, change } = this.#context;
    if (providers.length === 0) return [createStatusLine(doc, JOB_FORM_TEXT.noModels, 'bad')];

    return modelFields(doc, {
      ...{ providers, model: draft.model, effort: draft.effort, unchosen: JOB_FORM_TEXT.chooseModel },
      pick: (model, effort) => change({ model, effort }),
    });
  }

  #sourceFields(scope: ReturnType<typeof ruleScope>): (HTMLElement | false)[] {
    const { draft, change, typed } = this.#context;
    return [
      choiceField(this.#context, {
        label: scope ? JOB_FORM_TEXT.extra : JOB_FORM_TEXT.source,
        hint: scope ? JOB_FORM_TEXT.extraHint(scope) : JOB_FORM_TEXT.sourceHint,
        value: draft.sourceFrom,
        labels: scope ? { ...SOURCE_CHOICE, nothing: JOB_FORM_TEXT.noExtra } : SOURCE_CHOICE,
        pick: (sourceFrom) => change({ sourceFrom }),
      }),
      draft.sourceFrom === 'page' &&
        textField(this.#context, {
          ...{ label: JOB_FORM_TEXT.sourcePage, value: draft.sourcePage, maxLength: MAX_PAGE_TITLE_CHARS },
          onInput: (sourcePage) => typed({ sourcePage }),
        }),
    ];
  }

  #projectField(): HTMLElement {
    const { doc, draft, change } = this.#context;
    const options = [{ uuid: null, name: JOB_FORM_TEXT.noProject }, ...this.#projects];
    const shown = options.find(({ uuid }) => uuid === draft.project) ?? options[0];
    return settingsChoice(doc, {
      ...{ label: JOB_FORM_TEXT.project, hint: JOB_FORM_TEXT.projectHint },
      ...{ shown: shown?.name ?? JOB_FORM_TEXT.noProject, value: draft.project ?? '' },
      rows: () =>
        options.map(({ uuid, name }): MenuRow => ({
          ...{ kind: 'item', label: name, value: uuid ?? '', on: uuid === draft.project },
          pick: () => change({ project: uuid }),
        })),
    });
  }

  #limitFields(): (HTMLElement | false)[] {
    const { draft, change, typed } = this.#context;
    const { startOn, runsMissed, onlyAfterChanges, maxPerDay } = draft;
    return [
      startOn !== 'change' &&
        toggleField(this.#context, {
          ...{ label: JOB_FORM_TEXT.runsMissed, hint: JOB_FORM_TEXT.runsMissedHint, isOn: runsMissed },
          onToggle: () => change({ runsMissed: !runsMissed }),
        }),
      startOn === 'repeat' &&
        toggleField(this.#context, {
          ...{ label: JOB_FORM_TEXT.onlyAfterChanges, hint: JOB_FORM_TEXT.onlyAfterChangesHint },
          ...{ isOn: onlyAfterChanges, onToggle: () => change({ onlyAfterChanges: !onlyAfterChanges }) },
        }),
      choiceField<keyof typeof CHECK_CHOICES>(this.#context, {
        label: JOB_FORM_TEXT.check,
        hint: JOB_FORM_TEXT.checkHint,
        labels: CHECK_CHOICES,
        offered: ['auto', ...JOB_CHECK_SECONDS.map((seconds) => `${seconds}` as const)],
        value: draft.checkEverySeconds ? `${draft.checkEverySeconds}` : 'auto',
        pick: (value) => change({ checkEverySeconds: JOB_CHECK_SECONDS.find((seconds) => String(seconds) === value) }),
      }),
      dailyLimitField(this.#context, {
        label: JOB_FORM_TEXT.maxPerDay,
        value: maxPerDay,
        fallback: DEFAULT_RUNS_PER_DAY,
        save: (limit) => typed({ maxPerDay: limit }),
      }),
    ];
  }
}

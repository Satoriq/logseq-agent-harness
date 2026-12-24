import type { ProjectSummary } from '../../../../core/src/contracts/projects.ts';
import { JOB_LIMIT, JOB_PLACES } from '../../../../core/src/contracts/scheduled-jobs.ts';
import { MAX_PAGE_TITLE_CHARS } from '../../../../core/src/shared/text-limits.ts';
import type { ModelInfo, OpenPage, ProviderInfo } from '../../contracts/plugin-contracts.ts';
import { createElement, setChildren } from '../../shared/dom/element.ts';
import { keepFocus } from '../../shared/dom/keep-focus.ts';
import { createStatusLine, statusLineClassName } from '../../shared/dom/status-line.ts';
import { EFFORT_LABEL, effortRows, modelRows } from '../../shared/popup-menu/index.ts';
import type { MenuRow } from '../../shared/popup-menu/index.ts';
import { settingsChoice, settingsTextArea, stackedField } from '../settings-field.ts';
import { ConditionTools } from './condition-section.ts';
import { choiceField, listen, section, shortField, textField, toggleField } from './form-fields.ts';
import type { FormContext } from './form-fields.ts';
import { fitEffort } from './job-draft.ts';
import type { JobDraft } from './job-draft.ts';
import { JOB_TEMPLATES } from './job-templates-constants.ts';
import { INSTRUCTION_ROWS, JOB_FORM_TEXT, JOBS_CLASS, PLACE_CHOICE, SOURCE_CHOICE } from './jobs-dialog-constants.ts';
import { allowFields } from './allow-section.ts';
import { startFields, startMessage } from './start-section.ts';
import type { JobsPort } from './types.ts';

export type JobFormOptions = {
  doc: Document;
  signal: AbortSignal;
  port: Pick<JobsPort, 'readTrigger' | 'tryCondition'>;
  /** The page open in Logseq, to try a condition on. */
  page: OpenPage | null;
  providers: readonly ProviderInfo[];
  draft: JobDraft;
  isNew: boolean;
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
  #isMoreOpen = false;

  constructor(options: JobFormOptions) {
    const { doc, signal, draft, port, page } = options;
    this.#options = options;
    this.root = createElement(doc, 'div', { className: JOBS_CLASS.form });
    this.#startLine = createElement(doc, 'div', {});
    this.#context = {
      ...{ doc, signal, draft },
      change: (patch) => {
        Object.assign(draft, patch);
        this.#render();
      },
      typed: (patch) => {
        Object.assign(draft, patch);
        this.#renderStartLine();
      },
    };
    this.#condition = new ConditionTools({
      ...{ port, page, draft },
      render: () => {
        if (!signal.aborted) this.#render();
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
    const { doc, isNew } = this.#options;
    this.#renderStartLine();
    keepFocus(this.root, () =>
      setChildren(this.root, [
        isNew && this.#templateField(),
        section(doc, JOB_FORM_TEXT.what, this.#whatFields()),
        section(doc, JOB_FORM_TEXT.when, [...this.#startFields(), this.#startLine]),
        section(doc, JOB_FORM_TEXT.how, this.#howFields()),
        section(doc, JOB_FORM_TEXT.allow, allowFields(this.#context, this.#info?.provider.webSearch === true)),
        this.#moreFields(),
      ]),
    );
  }

  #renderStartLine(): void {
    const { text, tone } = startMessage(this.#context.draft, Date.now());
    this.#startLine.textContent = text;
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
          pick: () => change(draft),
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

  #startFields(): HTMLElement[] {
    return startFields(this.#context, this.#condition);
  }

  #howFields(): (HTMLElement | null | false)[] {
    const { draft, change } = this.#context;
    const { startOn, place } = draft;
    return [
      ...this.#modelFields(),
      choiceField(this.#context, {
        ...{ label: JOB_FORM_TEXT.place, value: place, labels: PLACE_CHOICE },
        offered: JOB_PLACES.filter((value) => value !== 'note' || startOn === 'change'),
        pick: (value) => change({ place: value }),
      }),
      ...this.#sourceFields(),
      this.#projects.length > 0 && this.#projectField(),
    ];
  }

  #modelFields(): HTMLElement[] {
    const { doc, providers } = this.#options;
    const { draft, change } = this.#context;
    if (providers.length === 0) return [createStatusLine(doc, JOB_FORM_TEXT.noModels, 'bad')];

    const info = this.#info;
    const model = settingsChoice(doc, {
      ...{ label: JOB_FORM_TEXT.model, hint: JOB_FORM_TEXT.modelHint },
      ...{ shown: info?.model.label ?? JOB_FORM_TEXT.chooseModel, value: draft.model?.model ?? '' },
      rows: () =>
        modelRows([...providers], {
          current: draft.model,
          choose: (choice) => {
            const effort = fitEffort(draft.effort, this.#find(choice)?.model);
            change({ model: choice, effort });
          },
        }),
    });
    if (!info || info.model.efforts.length < 2) return [model];

    const effort = settingsChoice(doc, {
      ...{ label: JOB_FORM_TEXT.effort, hint: JOB_FORM_TEXT.effortHint },
      ...{ shown: EFFORT_LABEL[draft.effort], value: draft.effort },
      rows: () => effortRows(info.model, draft.effort, (value) => change({ effort: value })),
    });
    return [model, effort];
  }

  #sourceFields(): (HTMLElement | false)[] {
    const { draft, change, typed } = this.#context;
    return [
      choiceField(this.#context, {
        ...{ label: JOB_FORM_TEXT.source, hint: JOB_FORM_TEXT.sourceHint },
        ...{ value: draft.sourceFrom, labels: SOURCE_CHOICE },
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

  #moreFields(): HTMLElement {
    const { doc, draft, change, typed, signal } = this.#context;
    const { startOn, runsMissed, onlyAfterChanges, maxPerDay } = draft;
    const fields = createElement(doc, 'details', {
      children: [
        createElement(doc, 'summary', { text: JOB_FORM_TEXT.more }),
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
        shortField(this.#context, {
          ...{ label: JOB_FORM_TEXT.maxPerDay, hint: JOB_FORM_TEXT.maxPerDayHint, type: 'number' },
          ...{ value: String(maxPerDay), range: [1, JOB_LIMIT.runsPerDay] },
          onInput: (value) => typed({ maxPerDay: Number(value) }),
        }),
      ],
    });
    fields.open = this.#isMoreOpen;
    fields.addEventListener('toggle', () => (this.#isMoreOpen = fields.open), { signal });
    return fields;
  }

  // ---------- the model ----------

  get #info(): { provider: ProviderInfo; model: ModelInfo } | null {
    return this.#find(this.#context.draft.model);
  }

  #find(choice: JobDraft['model']): { provider: ProviderInfo; model: ModelInfo } | null {
    const provider = this.#options.providers.find(({ id }) => id === choice?.provider);
    const model = provider?.models.find(({ id }) => id === choice?.model);
    return provider && model ? { provider, model } : null;
  }
}

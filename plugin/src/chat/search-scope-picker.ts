import type { ProjectSummary } from '../../../core/src/contracts/projects.ts';
import { ALL_NOTES, scopedQuestion } from '../../../core/src/tools/search-scope.ts';
import type { SearchScope } from '../../../core/src/tools/search-scope.ts';
import { createButton } from '../shared/dom/buttons.ts';
import { createElement, DOM_ATTRIBUTE, setChildren } from '../shared/dom/element.ts';
import { contextChoice, contextField, contextText } from './context-fields.ts';
import type { ContextChoice } from './context-fields.ts';
import { CONTEXT_POPOVER_CLASS } from './context-popover-constants.ts';
import type { ProjectsPort } from './project-picker/types.ts';
import { SCOPE_CLASS, SCOPE_DATES, SCOPE_SOURCES, SCOPE_TEXT } from './search-scope-constants.ts';

export type ScopePicker = {
  scope: SearchScope;
  listProjects?: ProjectsPort['list'] | undefined;
  change: (scope: SearchScope) => void;
};

export type ScopePickerOptions = ScopePicker & {
  doc: Document;
  signal: AbortSignal;
  /** Its height can be another one now. */
  onLayout: () => void;
};

/** Not a UUID, so no project can have it. */
const NO_PROJECT = 'all';

/** Which notes a note search may find for this tab. Each change counts at once. */
export class SearchScopePicker {
  readonly root: HTMLElement;
  readonly #options: ScopePickerOptions;
  #scope: SearchScope;
  #projects: readonly ProjectSummary[] = [];
  #isUnlisted = false;

  constructor(options: ScopePickerOptions) {
    this.#options = options;
    this.#scope = options.scope;
    this.root = createElement(options.doc, 'section', { className: SCOPE_CLASS.root });
    this.#render();
    void this.#loadProjects();
  }

  async #loadProjects(): Promise<void> {
    const { listProjects, signal } = this.#options;
    if (!listProjects) return;

    try {
      this.#projects = (await listProjects()) ?? [];
    } catch {
      this.#isUnlisted = true;
    }

    if (!signal.aborted) this.#render();
  }

  #change(change: Partial<SearchScope>): void {
    this.#scope = { ...this.#scope, ...change };
    this.#options.change(this.#scope);
    this.#render();
  }

  #render(): void {
    const { doc, onLayout } = this.#options;
    const isFiltered = scopedQuestion('', this.#scope) !== '';
    setChildren(this.root, [
      contextText(doc, CONTEXT_POPOVER_CLASS.sectionTitle, isFiltered ? SCOPE_TEXT.active : SCOPE_TEXT.title),
      createElement(doc, 'div', { className: SCOPE_CLASS.fields, children: this.#fields() }),
      createElement(doc, 'div', {
        className: SCOPE_CLASS.foot,
        children: [
          contextText(doc, CONTEXT_POPOVER_CLASS.toggleHint, SCOPE_TEXT.hint),
          isFiltered ? this.#resetButton() : null,
        ],
      }),
    ]);
    onLayout();
  }

  #fields(): HTMLElement[] {
    const { doc } = this.#options;
    const { source, date, from, to } = this.#scope;
    return [
      contextChoice(doc, {
        ...{ label: SCOPE_TEXT.sources, choices: SCOPE_SOURCES, value: source },
        onPick: (value) => this.#change({ source: value as SearchScope['source'] }),
      }),
      this.#reachField(),
      contextChoice(doc, {
        ...{ label: SCOPE_TEXT.date, choices: SCOPE_DATES, value: date },
        onPick: (value) => this.#change({ date: value as SearchScope['date'] }),
      }),
      this.#dayInput(SCOPE_TEXT.from, { value: from, max: to }, (day) => this.#change({ from: day })),
      this.#dayInput(SCOPE_TEXT.to, { value: to, min: from }, (day) => this.#change({ to: day })),
    ];
  }

  /** All notes, or those of one project only. */
  #reachField(): HTMLElement {
    const { doc } = this.#options;
    const { project: chosen } = this.#scope;
    const others = this.#projects.map(({ uuid, name }) => ({ value: uuid, label: name }));
    const isKnown = chosen === undefined || others.some(({ value }) => value === chosen);
    const choices: ContextChoice[] = [
      { value: NO_PROJECT, label: SCOPE_TEXT.allNotes },
      ...others,
      ...(isKnown ? [] : [{ value: chosen, label: SCOPE_TEXT.selected }]),
    ];
    return contextChoice(doc, {
      ...{ label: SCOPE_TEXT.projects, choices },
      ...(this.#isUnlisted ? { hint: SCOPE_TEXT.loadError } : {}),
      value: chosen ?? NO_PROJECT,
      onPick: (value) => this.#reach(value),
    });
  }

  #reach(value: string): void {
    const { source, date, from, to } = this.#scope;
    this.#scope = { source, date, from, to };
    this.#change(value === NO_PROJECT ? {} : { project: value });
  }

  #dayInput(
    label: string,
    { value, min = '', max = '' }: { value: string; min?: string; max?: string },
    onPick: (day: string) => void,
  ): HTMLElement {
    const { doc, signal } = this.#options;
    const input = createElement(doc, 'input', {
      className: SCOPE_CLASS.date,
      title: label,
      attributes: { [DOM_ATTRIBUTE.type]: 'date', [DOM_ATTRIBUTE.ariaLabel]: label, value, min, max },
    });
    input.addEventListener('change', () => onPick(input.value), { signal });
    return contextField(doc, { label, control: input });
  }

  #resetButton(): HTMLButtonElement {
    const { doc, signal, change } = this.#options;
    return createButton(doc, {
      ...{ className: SCOPE_CLASS.reset, label: SCOPE_TEXT.reset, title: SCOPE_TEXT.reset, signal },
      onClick: () => {
        this.#scope = ALL_NOTES;
        change(this.#scope);
        this.#render();
      },
    });
  }
}

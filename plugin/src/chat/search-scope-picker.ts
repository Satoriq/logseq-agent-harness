import type { ProjectsPort } from './project-picker/types.ts';
import { SCOPE_CLASS, SCOPE_TEXT } from './search-scope-constants.ts';
import { ALL_NOTES, scopedQuestion } from '../../../core/src/tools/search-scope.ts';
import type { SearchScope } from '../../../core/src/tools/search-scope.ts';
import { createElement } from '../shared/dom/element.ts';

export type ScopePicker = {
  scope: SearchScope;
  listProjects?: ProjectsPort['list'] | undefined;
  /** The chat's project; null for a chat without one. */
  project?: string | null;
  change: (scope: SearchScope) => void;
};

const REACH = { project: 'project', everywhere: 'everywhere' } as const;
type Select = (choices: Record<string, string>, value: string) => HTMLSelectElement;

/** Whether a chat of a project also searches the other notes. */
function reachField(select: Select, { scope, project }: ScopePicker): HTMLSelectElement {
  if (!project) {
    const field = select({ [REACH.everywhere]: SCOPE_TEXT.noProject }, REACH.everywhere);
    field.disabled = true;
    return field;
  }

  return select(
    { [REACH.project]: SCOPE_TEXT.onlyProject(project), [REACH.everywhere]: SCOPE_TEXT.everywhere },
    scope.everywhere ? REACH.everywhere : REACH.project,
  );
}

function createFields(doc: Document, picker: ScopePicker) {
  const { scope } = picker;
  const summary = createElement(doc, 'summary', { text: SCOPE_TEXT.title });

  const select: Select = (choices, value) => {
    const input = createElement(doc, 'select', {
      children: Object.entries(choices).map(([key, text]) =>
        createElement(doc, 'option', { text, attributes: { value: key } }),
      ),
    });
    input.value = value;
    return input;
  };

  const source = select(
    { all: 'All notes', pages: 'Non-journal pages', journals: 'Journals', tasks: 'Tasks' },
    scope.source,
  );
  const date = select({ created: 'Created', updated: 'Last edited', journal: 'Journal day' }, scope.date);
  const from = createElement(doc, 'input', { attributes: { type: 'date', value: scope.from } });
  const to = createElement(doc, 'input', { attributes: { type: 'date', value: scope.to } });
  const projects = reachField(select, picker);

  if (picker.listProjects || scope.project) {
    if (!picker.project && projects.options[0]) projects.options[0].text = SCOPE_TEXT.everywhere;

    if (scope.project) {
      projects.append(
        createElement(doc, 'option', { text: SCOPE_TEXT.selected, attributes: { value: scope.project } }),
      );
      projects.value = scope.project;
      projects.disabled = false;
    }
  }

  const label = (title: string, input: HTMLElement) =>
    createElement(doc, 'label', { children: [createElement(doc, 'span', { text: title }), input] });
  const reset = createElement(doc, 'button', { text: SCOPE_TEXT.reset, attributes: { type: 'button' } });
  const details = createElement(doc, 'details', {
    className: SCOPE_CLASS,
    children: [
      summary,
      label(SCOPE_TEXT.sources, source),
      label(SCOPE_TEXT.date, date),
      label(SCOPE_TEXT.from, from),
      label(SCOPE_TEXT.to, to),
      label(SCOPE_TEXT.projects, projects),
      createElement(doc, 'p', {
        text: SCOPE_TEXT.hint,
      }),
      reset,
    ],
  });
  return { summary, source, date, from, to, projects, reset, details };
}

export function searchScopePicker(doc: Document, picker: ScopePicker, signal: AbortSignal): HTMLElement {
  const { change } = picker;
  const { summary, source, date, from, to, projects, reset, details } = createFields(doc, picker);

  const defaultReach = picker.project ? REACH.project : REACH.everywhere;

  if (picker.listProjects) {
    void picker
      .listProjects()
      .then((items) => {
        if (signal.aborted) return;

        for (const { uuid, name } of items ?? []) {
          const existing = Array.from(projects.options).find((option) => option.value === uuid);
          if (existing) existing.text = name;
          else projects.append(createElement(doc, 'option', { text: name, attributes: { value: uuid } }));
        }

        projects.disabled = projects.options.length < 2;
      })
      .catch(() => {
        projects.title = SCOPE_TEXT.loadError;
      });
  }

  function update() {
    const selected = {
      source: source.value as SearchScope['source'],
      date: date.value as SearchScope['date'],
      from: from.value,
      to: to.value,
      ...(picker.project && projects.value === REACH.everywhere ? { everywhere: true } : {}),
      ...(projects.value !== REACH.everywhere && projects.value !== REACH.project ? { project: projects.value } : {}),
    };
    summary.textContent = scopedQuestion('', selected) ? SCOPE_TEXT.active : SCOPE_TEXT.title;
    from.max = to.value;
    to.min = from.value;
    change(selected);
  }

  details.addEventListener('change', update, { signal });
  reset.addEventListener(
    'click',
    () => {
      source.value = ALL_NOTES.source;
      date.value = ALL_NOTES.date;
      from.value = '';
      to.value = '';
      projects.value = defaultReach;

      update();
    },
    { signal },
  );
  update();
  return details;
}

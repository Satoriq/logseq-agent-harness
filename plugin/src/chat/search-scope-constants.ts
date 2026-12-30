import type { SearchScope } from '../../../core/src/tools/search-scope.ts';

export const SCOPE_CLASS = {
  root: 'lsai-search-scope',
  fields: 'lsai-search-scope-fields',
  foot: 'lsai-search-scope-foot',
  date: 'lsai-field-pick lsai-search-scope-date',
  reset: 'lsai-btn2',
} as const;

export const SCOPE_TEXT = {
  title: 'Note search scope',
  reset: 'Reset scope',
  hint: 'Filters apply only to note searches in this tab.',
  active: 'Note search scope · filtered',
  projects: 'Projects',
  selected: 'Selected project',
  loadError: 'Could not load projects',
  allNotes: 'All notes',
  sources: 'Sources',
  date: 'Date field',
  from: 'From',
  to: 'Through',
} as const;

export const SCOPE_SOURCES: readonly { value: SearchScope['source']; label: string }[] = [
  { value: 'all', label: 'All notes' },
  { value: 'pages', label: 'Non-journal pages' },
  { value: 'journals', label: 'Journals' },
  { value: 'tasks', label: 'Tasks' },
];

export const SCOPE_DATES: readonly { value: SearchScope['date']; label: string }[] = [
  { value: 'created', label: 'Created' },
  { value: 'updated', label: 'Last edited' },
  { value: 'journal', label: 'Journal day' },
];

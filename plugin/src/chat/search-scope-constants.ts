export const SCOPE_CLASS = 'lsai-search-scope';
export const SCOPE_TEXT = {
  title: 'Note search scope',
  reset: 'Reset scope',
  hint: 'Filter note matches in this tab without changing the chat’s project, attached context, history or direct reads.',
  active: 'Note search scope · filtered',
  projects: 'Projects',
  selected: 'Selected project',
  loadError: 'Could not load projects',
  noProject: 'Not in a project',
  onlyProject: (name: string) => `Only “${name}”`,
  everywhere: 'All notes',
  sources: 'Sources',
  date: 'Date field',
  from: 'From',
  to: 'Through',
} as const;

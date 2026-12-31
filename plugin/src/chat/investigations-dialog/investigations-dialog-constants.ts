import type { InvestigationScope } from '../../../../core/src/contracts/investigations.ts';
import { PROJECT_HEADING } from '../../../../core/src/contracts/projects.ts';
import { plural } from '../../../../core/src/shared/text-format.ts';

export const INVESTIGATIONS_CLASS = {
  hint: 'lsai-hint',
  list: 'lsai-import-files',
  item: 'lsai-import-file',
  question: 'lsai-import-name',
  buttons: 'lsai-investigation-buttons',
  form: 'lsai-investigation-form',
  examples: 'lsai-investigation-examples',
  stackedField: 'lsai-field lsai-field-stack',
  fieldTitle: 'lsai-setting-title',
  input: 'lsai-input',
  textArea: 'lsai-input lsai-chat-instructions',
  primaryButton: 'lsai-primary',
  secondaryButton: 'lsai-btn2',
} as const;

export const INVESTIGATIONS_KEY = 'project-investigations';
export const QUESTION_ROWS = 2;
/** While one runs, the window asks the Orchestrator this often. */
export const REFRESH_MS = 2_000;

function amount(count: number, noun: string): string {
  return `${count.toLocaleString('en-US')} ${plural(count, noun)}`;
}

export const INVESTIGATIONS_TEXT = {
  title: (name: string) => `Investigations in “${name}”`,
  close: 'Close',
  about: `Ask one question. The model reads every accessible note in your selection, a few at a time, looking for evidence that supports or challenges possible answers. It saves the answer and verified quotes under “${PROJECT_HEADING.investigations}” on the project’s page.`,
  examples: 'Examples',
  questions: [
    'What patterns appear before my periods of burnout?',
    'Which business ideas have I repeatedly returned to over the years?',
    'How have my opinions about a particular subject changed?',
    'Which decisions contradict my stated priorities?',
    'What have I learned from my unsuccessful experiments?',
    'Why do my personal projects usually stall?',
  ],
  loading: 'Reading…',
  failed: 'The Orchestrator did not answer.',
  question: 'Question',
  questionPlaceholder: 'What would you like to find out?',
  scope: 'Notes',
  scopeHint: 'A long note counts as several.',
  words: 'Keywords (optional)',
  wordsPlaceholder: 'Leave blank for all notes or try “work, sleep”',
  limit: 'Stop after',
  limitHint: 'You can continue later, even with another model.',
  model: (label: string) => `Read by ${label}, the model of this chat.`,
  noModel: 'Choose a Claude, Codex, API or Ollama model for this chat first. The browser-local ones can’t do this.',
  count: 'Count notes',
  countTitle: 'Shows how much would be read. Nothing is sent yet.',
  counting: 'Counting the notes…',
  counted: (notes: number, tokens: number) =>
    `${amount(notes, 'note')}, about ${amount(tokens, 'token')} in all, sent to the model in parts.`,
  nothing: 'No notes were found. Try other words.',
  start: 'Start',
  startTitle: 'Writes the question on the project’s page and starts reading',
  starting: 'Starting…',
  open: 'Open',
  openTitle: 'Shows it on the project’s page',
  stop: 'Stop',
  stopTitle: 'What was found stays. You can go on later.',
  goOn: 'Continue',
  goOnTitle: (label: string) => `Goes on with ${label}. Notes that were read are not read again, unless they changed.`,
} as const;

export const SCOPE_CHOICE: Readonly<Record<InvestigationScope, string>> = {
  project: 'This project',
  graph: 'The whole graph',
};

/** Zero reads all of them. */
export const LIMIT_CHOICES = [0, 50, 100, 250, 500] as const;

export function limitLabel(limit: number): string {
  return limit === 0 ? 'All notes' : amount(limit, 'note');
}

export const STATE_LABEL = {
  progress: (read: number, total: number, findings: number) =>
    `${read} of ${amount(total, 'note')} read, ${amount(findings, 'finding')}`,
  /** The first part isn't read yet, so the number of notes isn't known. */
  waiting: 'Looking for the notes',
  running: 'Running',
  stopped: 'Stopped',
  done: 'Finished',
} as const;

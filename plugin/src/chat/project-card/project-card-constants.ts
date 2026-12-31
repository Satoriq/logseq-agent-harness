export const PROJECT_CARD_CLASS = {
  card: 'lsai-project-card',
  head: 'lsai-project-card-head',
  close: 'lsai-icon',
  row: 'lsai-project-card-row',
  label: 'lsai-project-card-label',
  text: 'lsai-project-card-text',
  warning: 'lsai-project-card-warning',
  check: 'lsai-btn2 lsai-project-card-check',
  decision: 'lsai-project-card-decision',
  hint: 'lsai-hint',
} as const;

export const PROJECT_REVIEW_KEY = 'project-review';
export const MAX_NEWER_SHOWN = 3;
export const MAX_DECISIONS_CHECKED = 20;
export const MAX_NOTE_CHARACTERS = 160;

export const PROJECT_CARD_TEXT = {
  label: (name: string) => `Where “${name}” stands`,
  close: 'Hide this card',
  decision: 'Last decision',
  why: 'Why',
  question: 'Next open',
  newer: 'Newer note',
  open: 'Open this block in Logseq',
  check: 'Check this',
  checkTitle: 'Puts a question about these two notes into the text box. Nothing is sent before you press Enter.',
  /** Only ids: the model reads both notes itself, under its own privacy rules. */
  ask: (note: string, decision: string) =>
    `Could the newer note [id:${note}] change our decision [id:${decision}]? Read both and compare them.`,
  unmarked: 'Not private',
  unmarkedText: (pages: readonly string[]) =>
    `Cloud models can read ${pages.map((page) => `“${page}”`).join(' and ')}, though its heading here is private.`,
  mark: 'Make private',
  markTitle: 'Adds #private to the page',
  markFailed: 'Could not mark it. Is the Orchestrator running?',
  marked: 'Marked #private.',
  dated: (text: string, day: string) => `${text} · ${day}`,
} as const;

export const PROJECT_REVIEW_TEXT = {
  title: (name: string) => `Newer notes about “${name}”`,
  close: 'Close',
  about: 'Decisions that hold today, and notes written after them about the same thing. No model reads them here.',
  searching: 'Searching your notes…',
  none: 'No newer note about any decision was found.',
  noDecisions: 'This project has no confirmed decision yet.',
  noIndex: 'This needs the note index. Build it in Settings → Note search.',
  failed: 'Could not read this project.',
} as const;

import type { ModelChoice } from './bridge-settings.ts';

/** Where an investigation looks: the notes of its project, or every note with the words the user gave. */
export type InvestigationScope = 'project' | 'graph';
export type InvestigationState = 'running' | 'stopped' | 'done';

export const MAX_INVESTIGATION_QUESTION_CHARACTERS = 1_000;
export const MAX_INVESTIGATION_WORDS_CHARACTERS = 300;

/** One investigation as the panel lists it. The question comes from the graph each time. */
export type InvestigationSummary = {
  uuid: string;
  question: string;
  state: InvestigationState;
  read: number;
  total: number;
  findings: number;
  /** The model that works on it now, or did last. */
  model?: string;
  /** Why it stopped by itself. */
  problem?: string;
};

export type InvestigationRequest = {
  question: string;
  scope: InvestigationScope;
  /** Words or phrases, separated by commas. Needed for the whole graph. */
  words: string;
  choice: ModelChoice;
  /** Stop after this many notes. Without it, all are read. */
  maxNotes?: number;
};

/** What a start would read. Tokens are an estimate. */
export type InvestigationEstimate = { notes: number; tokens: number };

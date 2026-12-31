import type { ModelChoice } from './orchestrator-settings.ts';

/** An investigation can cover its project or the whole graph. Both respect the model's access. */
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
  /** Comma-separated words or phrases. Leave empty to include every readable note in scope. */
  words: string;
  choice: ModelChoice;
  /** Stop after this many notes. Without it, all are read. */
  maxNotes?: number;
};

/** What a start would read. Tokens are an estimate. */
export type InvestigationEstimate = { notes: number; tokens: number };

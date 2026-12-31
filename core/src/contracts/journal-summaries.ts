import type { ModelChoice } from './orchestrator-settings.ts';

/** Finished weeks and months of the journal in a few lines each, on a page of their own. */
export const JOURNAL_SUMMARIES_PAGE = 'AI Journal Summaries';

/** How far back a run goes, in weeks. */
export const SUMMARY_RANGE = { quarter: 13, year: 53, all: Number.MAX_SAFE_INTEGER } as const;
export type SummaryRange = keyof typeof SUMMARY_RANGE;

export type SummaryRequest = { range: SummaryRange; choice: ModelChoice };

/** What a run would write, before it starts. */
export type SummaryEstimate = { weeks: number; months: number; tokens: number };

export type SummaryState = {
  weeks: number;
  months: number;
  /** The page, once there is one. */
  page: string | null;
  run: { done: number; total: number; model: string } | null;
  /** Why the last run ended early. */
  problem?: string;
  /** Writes finished weeks and months by itself, with this model. */
  daily: ModelChoice | null;
};

import { KRAKEN_ALL_LEVELS } from '../../../../core/src/contracts/work-limits.ts';
import type { SearchSettings } from '../../../../core/src/contracts/search-settings.ts';

/** The name of Kraken's own step in the reply's activity, and the prefix of its model calls there. */
export const KRAKEN_STEP = 'kraken';
export const KRAKEN_SUMMARY_STEP = 'kraken_summary';

/** The report never takes more of the answering model's window than this, whatever the setting says. */
export const MAX_REPORT_PERCENT = 50;
/** A chat longer than the window is summarized in pieces of this share, which leaves room to answer. */
export const SUMMARY_PIECE_PERCENT = 50;
/** What Kraken may read on a model that cannot compact. The chat and the report need the rest. */
export const MAX_READS_PERCENT = 50;
/** One page can be read again with another depth or limit, but not without end. The next part of a long list is new. */
export const MAX_READS_PER_TARGET = 3;

type Levels = Pick<SearchSettings, 'levelsUp' | 'levelsDown'>;

function shownLevels(count: number): string {
  return count === KRAKEN_ALL_LEVELS ? '∞' : String(count);
}

export const KRAKEN_TEXT = {
  step: ({ levelsUp, levelsDown }: Levels, searchesWeb: boolean) =>
    `following links with Kraken (${shownLevels(levelsUp)} up, ${shownLevels(levelsDown)} down${searchesWeb ? ', web' : ''})`,
  reportSize: (tokens: number) => `report of about ${tokens.toLocaleString('en-US')} tokens`,
  summaryStep: 'summarizing the chat for Kraken',
  summaryDone: 'summary ready',
  summaryFailed: 'failed',
  summaryFallback: 'The chat could not be summarized for Kraken, so it got only the newest part.',
  shortening: (tokens: number) =>
    `Kraken's report is about ${tokens.toLocaleString('en-US')} tokens, so Kraken is shortening it.`,
  truncated:
    'Kraken’s report was still too long and was cut at the token limit. The limit is in the chat’s Search settings.',
  failedStep: 'stopped',
  failed: (reason: string) => `Kraken did not finish (${reason}). This answer goes on without its report.`,
  stoppedEarly: 'it was stopped',
  noReport: 'it returned no report',
  preview: 'Kraken runs before this prompt is sent. Its report is added then and is not shown here.',
} as const;

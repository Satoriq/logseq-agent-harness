import type { ProjectAccess, SearchReview } from '../../../../core/src/contracts/tool.ts';
import {
  searchSettingsOf,
  type FoundLimits,
  type SearchSettings,
} from '../../../../core/src/contracts/search-settings.ts';
import type { SearchScope } from '../../../../core/src/tools/search-scope.ts';
import { splitQuestion } from '../../../../core/src/tools/search-scope.ts';
import type { Locality } from '../../../../core/src/policy/privacy-policy.ts';
import { toolBudget } from '../../providers/cli-budget.ts';
import { KrakenReads, krakenReadBudget } from '../kraken/kraken-reads.ts';
import type { PreparedTurn, StartTurnInput, TurnRunnerOptions } from './types.ts';

/** What the tools may read for one turn. */
export type ReadLimits = {
  reviewSearch?: SearchReview | undefined;
  /** Scope chosen for this message. Privacy checks still apply independently. */
  searchScope?: SearchScope | undefined;
  /** The project that this message searches in, when it searches only one. */
  project?: ProjectAccess | undefined;
  /** The chat's project, whatever this message searches. */
  homeProject?: string | undefined;
  /** The most characters one read returns. */
  toolChars?: number | undefined;
  /** How much one search may bring, from the chat's search settings. */
  searchLimits?: FoundLimits | undefined;
  agentSearchLimits?: FoundLimits | undefined;
  /** What its Kraken run already read. */
  krakenReads?: KrakenReads;
};

/**
 * What the user chose for this message: the note search box, and the chat's project. A chat of a project searches
 * all notes until the user picks a project there. A job has nobody who picks, so it stays with its own project.
 */
export function searchLimitsOf(
  { text, project, mode }: Pick<StartTurnInput, 'text' | 'project' | 'mode'>,
  locality: Locality,
  projects: TurnRunnerOptions['projects'],
): Pick<ReadLimits, 'searchScope' | 'project' | 'homeProject'> {
  const { scope } = splitQuestion(text);
  const jobProject = mode === undefined ? undefined : project;
  return {
    searchScope: scope,
    project: projects?.access(scope?.project ?? jobProject, locality),
    homeProject: project ?? undefined,
  };
}

function foundLimits(
  { notes, pictures, chatAnswers, wordResults, hybridWords, hybridVectors, bm25Cutoff, gemmaCutoff }: FoundLimits,
  { filterResults, rrfLimit }: Pick<SearchSettings, 'filterResults' | 'rrfLimit'>,
): FoundLimits {
  return {
    notes,
    pictures,
    chatAnswers,
    wordResults,
    hybridWords,
    hybridVectors,
    rrf: !filterResults,
    rrfLimit,
    bm25Cutoff: bm25Cutoff ?? null,
    gemmaCutoff: gemmaCutoff ?? null,
  };
}

export function readLimitsFor(turn: PreparedTurn): ReadLimits {
  const settings = searchSettingsOf(turn.options);
  return {
    toolChars: toolBudget(turn),
    searchLimits: foundLimits(settings, settings),
    ...(settings.agentLimits ? { agentSearchLimits: foundLimits(settings.agentLimits, settings) } : {}),
    ...(turn.kraken ? { krakenReads: new KrakenReads(krakenReadBudget(turn)) } : {}),
  };
}

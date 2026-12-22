import type { ProjectAccess } from '../../../../core/src/contracts/tool.ts';
import type { SearchScope } from '../../../../core/src/tools/search-scope.ts';
import { splitQuestion } from '../../../../core/src/tools/search-scope.ts';
import type { Locality } from '../../../../core/src/policy/privacy-policy.ts';
import { toolBudget } from '../../providers/cli-budget.ts';
import { KrakenReads, krakenReadBudget } from '../kraken/kraken-reads.ts';
import type { PreparedTurn, StartTurnInput, TurnRunnerOptions } from './types.ts';

/** What the tools may read for one turn. */
export type ReadLimits = {
  /** Scope chosen for this message. Privacy checks still apply independently. */
  searchScope?: SearchScope | undefined;
  /** The chat's project, when this message searches only inside it. */
  project?: ProjectAccess | undefined;
  /** The chat's project, also when this message searches further. */
  homeProject?: string | undefined;
  /** The most characters one read returns. */
  toolChars?: number | undefined;
  /** What its Kraken run already read. */
  krakenReads?: KrakenReads;
};

/** What the user chose for this message: the note search box, and the chat's project. */
export function searchLimitsOf(
  { text, project }: Pick<StartTurnInput, 'text' | 'project'>,
  locality: Locality,
  projects: TurnRunnerOptions['projects'],
): Pick<ReadLimits, 'searchScope' | 'project' | 'homeProject'> {
  const { scope } = splitQuestion(text);
  return {
    searchScope: scope,
    project: projects?.access(scope?.project ?? project, locality, scope),
    homeProject: project ?? undefined,
  };
}

export function readLimitsFor(turn: PreparedTurn): ReadLimits {
  const toolChars = toolBudget(turn);
  return turn.kraken ? { toolChars, krakenReads: new KrakenReads(krakenReadBudget(turn)) } : { toolChars };
}

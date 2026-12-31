import { parseArgs } from 'node:util';
import { isEffort } from '../../../orchestrator/src/providers/provider-utils.ts';
import {
  AGENT_ERROR,
  CLAUDE_PROVIDER,
  DEFAULT_MODEL,
  DEFAULT_PLAN_LIMIT,
  FULL_PLAN,
  MAX_REPEATS,
} from '../agent/agent-constants.ts';
import { isSearchModel, SEARCH_MODELS } from '../eval-search.ts';
import type { SearchModelName } from '../eval-search.ts';
import { checkedValue, isLabel, isModelName, numberUpTo } from '../option-values.ts';
import type { WorkModel } from './work-attempt.ts';
import { MAX_PLACES, PRACTICE_ERROR } from '../practice/practice-constants.ts';
import { WORK_ERROR } from './work-constants.ts';

const NO_SEARCH = 'off';
/** Marks in the name of a model that a file name cannot have. */
const NOT_IN_FILE_NAME = /[:/]/gu;

export type WorkOptions = {
  /** Kinds of task and task ids. Every task when left out. */
  only: string[] | undefined;
  /** Only the tasks that do not always work in this saved score sheet. */
  weakIn: string | undefined;
  repeat: number;
  model: WorkModel;
  /** The name under which the results are kept, to compare them with others later. */
  label: string;
  /** Null: without search by meaning, as before the user has built the index. */
  search: SearchModelName | null;
  /** From 0 to 1: the share of the plan after which no new task starts. */
  planLimit: number;
  /** How many tasks are done at the same time. */
  places: number;
  continue: boolean;
  report: boolean;
  save: boolean;
};

export function readWorkOptions(args: string[]): WorkOptions {
  const { values } = parseArgs({
    args,
    options: {
      only: { type: 'string' },
      'weak-in': { type: 'string' },
      repeat: { type: 'string', default: '1' },
      provider: { type: 'string', default: CLAUDE_PROVIDER },
      model: { type: 'string', default: DEFAULT_MODEL },
      effort: { type: 'string', default: 'auto' },
      label: { type: 'string' },
      search: { type: 'string', default: 'qwen' },
      'plan-limit': { type: 'string', default: DEFAULT_PLAN_LIMIT },
      places: { type: 'string', default: String(MAX_PLACES) },
      continue: { type: 'boolean', default: false },
      report: { type: 'boolean', default: false },
      save: { type: 'boolean', default: false },
    },
  });
  const { only, search, provider } = values;
  const model = checkedValue(values.model, isModelName, AGENT_ERROR.model);
  const searchChoices = `Use --search=${[...Object.keys(SEARCH_MODELS), NO_SEARCH].join('|')}`;
  return {
    only: only?.split(','),
    weakIn: values['weak-in'],
    repeat: numberUpTo(values.repeat, MAX_REPEATS, AGENT_ERROR.repeat),
    model: { provider, model, effort: checkedValue(values.effort, isEffort, AGENT_ERROR.effort) },
    label: checkedValue(values.label ?? model.replace(NOT_IN_FILE_NAME, '-'), isLabel, WORK_ERROR.label),
    search: search === NO_SEARCH ? null : checkedValue(search, isSearchModel, searchChoices),
    planLimit: numberUpTo(values['plan-limit'], FULL_PLAN, AGENT_ERROR.planLimit) / FULL_PLAN,
    places: numberUpTo(values.places, MAX_PLACES, PRACTICE_ERROR.places),
    ...{ continue: values.continue, report: values.report, save: values.save },
  };
}

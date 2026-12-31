import { parseArgs } from 'node:util';
import { isEffort } from '../../../orchestrator/src/providers/provider-utils.ts';
import { isSearchModel, SEARCH_MODELS } from '../eval-search.ts';
import type { SearchModelName } from '../eval-search.ts';
import { checkedValue, isModelName, numberUpTo } from '../option-values.ts';
import {
  AGENT_ERROR,
  AGENT_MODES,
  DEFAULT_MODEL,
  DEFAULT_PLAN_LIMIT,
  DEFAULT_SET,
  FULL_PLAN,
  MAX_REPEATS,
} from './agent-constants.ts';
import type { AgentMode } from './agent-constants.ts';
import { isQuestionSet, QUESTION_SET_NAMES } from './agent-questions.ts';
import type { QuestionSet } from './agent-questions.ts';
import type { AgentModel } from './eval-panel.ts';

export type AgentOptions = {
  set: QuestionSet;
  modes: AgentMode[];
  /** Kinds of question and question ids. Every question when left out. */
  only: string[] | undefined;
  repeat: number;
  model: AgentModel;
  search: SearchModelName;
  /** From 0 to 1: the share of the plan after which no new question starts. */
  planLimit: number;
  continue: boolean;
  report: boolean;
  save: boolean;
};

function chosenModes(mode: string | undefined): AgentMode[] {
  const modes = AGENT_MODES.filter((name) => mode === undefined || mode === name);
  if (modes.length === 0) throw new Error(`Use --mode=${AGENT_MODES.join('|')}`);

  return modes;
}

function chosenModel(model: string, effort: string): AgentModel {
  return {
    model: checkedValue(model, isModelName, AGENT_ERROR.model),
    effort: checkedValue(effort, isEffort, AGENT_ERROR.effort),
  };
}

export function readAgentOptions(args: string[]): AgentOptions {
  const { values } = parseArgs({
    args,
    options: {
      mode: { type: 'string' },
      only: { type: 'string' },
      set: { type: 'string', default: DEFAULT_SET },
      repeat: { type: 'string', default: '1' },
      model: { type: 'string', default: DEFAULT_MODEL },
      effort: { type: 'string', default: 'auto' },
      search: { type: 'string', default: 'qwen' },
      'plan-limit': { type: 'string', default: DEFAULT_PLAN_LIMIT },
      continue: { type: 'boolean', default: false },
      report: { type: 'boolean', default: false },
      save: { type: 'boolean', default: false },
    },
  });
  const { effort, model, search, mode, only, set, save } = values;
  if (save && (mode ?? only) !== undefined) throw new Error(AGENT_ERROR.partBaseline);

  return {
    set: checkedValue(set, isQuestionSet, `Use --set=${QUESTION_SET_NAMES.join('|')}`),
    modes: chosenModes(mode),
    only: only?.split(','),
    repeat: numberUpTo(values.repeat, MAX_REPEATS, AGENT_ERROR.repeat),
    model: chosenModel(model, effort),
    search: checkedValue(search, isSearchModel, `Use --search=${Object.keys(SEARCH_MODELS).join('|')}`),
    planLimit: numberUpTo(values['plan-limit'], FULL_PLAN, AGENT_ERROR.planLimit) / FULL_PLAN,
    continue: values.continue,
    report: values.report,
    save,
  };
}

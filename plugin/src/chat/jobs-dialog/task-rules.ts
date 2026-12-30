import { promptButton, type PromptPort } from '../mode-prompt.ts';
import { DEFAULT_TASK_RUNS_PER_DAY } from '../../../../core/src/contracts/task-jobs.ts';
import type { TaskJobRules } from '../../../../core/src/contracts/task-jobs.ts';
import type { ProviderInfo } from '../../contracts/plugin-contracts.ts';
import { createElement } from '../../shared/dom/element.ts';
import { createStatusLine } from '../../shared/dom/status-line.ts';
import type { MenuRow, ModelChoice } from '../../shared/popup-menu/index.ts';
import { allowRuleFields, changesUnasked } from './allow-section.ts';
import { dailyLimitField, toggleField } from './form-fields.ts';
import type { FieldContext } from './form-fields.ts';
import { JOB_FORM_TEXT, JOBS_CLASS, TASK_RULES_TEXT } from './jobs-dialog-constants.ts';
import { findModel, modelFields } from './model-fields.ts';

export type TaskRulesOptions = FieldContext & {
  prompts?: PromptPort | null;
  providers: readonly ProviderInfo[];
  /** What a new chat would use. */
  defaultModel: ModelChoice;
  save: (rules: TaskJobRules) => void;
};

/** One set of rules for all tasks with the tag. Each choice is saved at once. */
export function taskRuleFields(rules: TaskJobRules, options: TaskRulesOptions): HTMLElement {
  const { doc, save } = options;
  const { savesResult, allow } = rules;
  return createElement(doc, 'div', {
    className: JOBS_CLASS.rules,
    children: [
      createStatusLine(doc, TASK_RULES_TEXT.about),
      options.prompts && promptButton(doc, options.prompts, 'jobs'),
      ...allowRuleFields(options, allow, (changed) => save({ ...rules, allow: changed })),
      ...webFields(rules, options),
      ...taskModelFields(rules, options),
      dailyLimitField(options, {
        label: TASK_RULES_TEXT.maxPerDay,
        value: rules.maxPerDay,
        fallback: DEFAULT_TASK_RUNS_PER_DAY,
        autoSave: true,
        save: (maxPerDay) => save({ ...rules, maxPerDay }),
      }),
      toggleField(options, {
        ...{ label: TASK_RULES_TEXT.results, hint: TASK_RULES_TEXT.resultsHint, isOn: savesResult },
        onToggle: () => save({ ...rules, savesResult: !savesResult }),
      }),
    ],
  });
}

function webFields(rules: TaskJobRules, options: TaskRulesOptions): (HTMLElement | false)[] {
  const { doc, providers, defaultModel, save } = options;
  const { web, model, allow } = rules;
  const canSearch = findModel(providers, model ?? defaultModel)?.provider.webSearch === true;
  return [
    toggleField(options, {
      ...{ label: JOB_FORM_TEXT.web, hint: canSearch ? TASK_RULES_TEXT.webHint : TASK_RULES_TEXT.noWebHint },
      ...{ isOn: web, onToggle: () => save({ ...rules, web: !web }) },
    }),
    web && canSearch && changesUnasked(allow) && createStatusLine(doc, TASK_RULES_TEXT.webWithChanges, 'bad'),
  ];
}

function taskModelFields(rules: TaskJobRules, { doc, providers, save }: TaskRulesOptions): (HTMLElement | null)[] {
  const { model } = rules;
  const sameAsChats: MenuRow = {
    ...{ kind: 'item', label: TASK_RULES_TEXT.sameModel, value: '', on: model === null },
    pick: () => save({ ...rules, model: null }),
  };
  return modelFields(doc, {
    ...{ providers, model, effort: model?.effort ?? 'auto', unchosen: TASK_RULES_TEXT.sameModel },
    firstRows: [sameAsChats],
    pick: (choice, effort) => save({ ...rules, model: { ...choice, effort } }),
  });
}

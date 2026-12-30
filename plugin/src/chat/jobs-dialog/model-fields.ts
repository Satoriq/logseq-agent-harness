import { DEFAULT_MODEL } from '../../../../core/src/contracts/default-model-constants.ts';
import type { Effort } from '../../../../core/src/contracts/provider.ts';
import type { ModelInfo, ProviderInfo } from '../../contracts/plugin-contracts.ts';
import { EFFORT_LABEL, effortRows, modelRows } from '../../shared/popup-menu/index.ts';
import type { MenuRow, ModelChoice } from '../../shared/popup-menu/index.ts';
import { settingsChoice } from '../settings-field.ts';
import { fitEffort } from './job-draft.ts';
import { JOB_FORM_TEXT } from './jobs-dialog-constants.ts';

/** The model that does the work, and its effort. */

type ModelFieldOptions = {
  providers: readonly ProviderInfo[];
  model: ModelChoice | null;
  effort: Effort;
  /** Shown while no model is chosen. */
  unchosen: string;
  /** Choices above the models. */
  firstRows?: MenuRow[];
  pick: (model: ModelChoice, effort: Effort) => void;
};

export function findModel(
  providers: readonly ProviderInfo[],
  choice: ModelChoice | null,
): { provider: ProviderInfo; model: ModelInfo } | null {
  const provider = providers.find(({ id }) => id === choice?.provider);
  const model = provider?.models.find(({ id }) => id === choice?.model);
  return provider && model ? { provider, model } : null;
}

/** The user's default model if it runs in the cloud, else the usual one, else the first that does. */
export function defaultCloudModel(providers: readonly ProviderInfo[], wanted: ModelChoice): ModelChoice | null {
  const cloud = providers.filter(({ locality }) => locality === 'cloud');
  const known = [wanted, DEFAULT_MODEL].find((choice) => findModel(cloud, choice) !== null);
  if (known) return { provider: known.provider, model: known.model };

  const [first] = cloud.flatMap(({ id, models }) => models.map((model) => ({ provider: id, model: model.id })));
  return first ?? null;
}

export function modelFields(doc: Document, options: ModelFieldOptions): (HTMLElement | null)[] {
  const { providers, model, effort, unchosen, firstRows = [], pick } = options;
  const chosen = findModel(providers, model)?.model.label ?? model?.model;
  const models = settingsChoice(doc, {
    ...{ label: JOB_FORM_TEXT.model, hint: JOB_FORM_TEXT.modelHint },
    ...{ shown: chosen ?? unchosen, value: model?.model ?? '' },
    rows: () => [
      ...firstRows,
      ...modelRows([...providers], {
        current: model,
        choose: (choice) => pick(choice, fitEffort(effort, findModel(providers, choice)?.model)),
      }),
    ],
  });
  return [models, model && effortField(doc, model, options)];
}

function effortField(
  doc: Document,
  model: ModelChoice,
  { providers, effort, pick }: ModelFieldOptions,
): HTMLElement | null {
  const info = findModel(providers, model)?.model;
  if (!info || info.efforts.length < 2) return null;

  return settingsChoice(doc, {
    ...{ label: JOB_FORM_TEXT.effort, hint: JOB_FORM_TEXT.effortHint },
    ...{ shown: EFFORT_LABEL[effort], value: effort },
    rows: () => effortRows(info, effort, (value) => pick(model, value)),
  });
}

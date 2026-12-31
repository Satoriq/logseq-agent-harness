import type { ModelChoice } from './orchestrator-settings.ts';
import { DEFAULT_EFFORT_CHOICES, DEFAULT_MODEL } from './default-model-constants.ts';
import type { SharedPreferences } from './panel-state.ts';
import type { Effort } from './provider.ts';

/** The panel and the Orchestrator read the user's default model the same way. */

export type DefaultModel = ModelChoice & { effort: Effort };

export function effortForLabel(label: unknown): Effort {
  return DEFAULT_EFFORT_CHOICES.find((choice) => choice.label === label)?.effort ?? 'auto';
}

/** The default model as the plugin last shared it with the Orchestrator. */
export function defaultModelFrom(preferences: SharedPreferences): DefaultModel {
  const { prefDefaultProvider: provider, prefDefaultModel: model, defaultEffort } = preferences;
  const isChosen = typeof provider === 'string' && provider !== '' && typeof model === 'string' && model !== '';
  return { ...(isChosen ? { provider, model } : DEFAULT_MODEL), effort: effortForLabel(defaultEffort) };
}

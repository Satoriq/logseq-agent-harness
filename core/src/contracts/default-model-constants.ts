import type { ModelChoice } from './orchestrator-settings.ts';
import type { Effort } from './provider.ts';

/** What a new chat starts with, until the user picks another model on the settings page. */
export const DEFAULT_MODEL: ModelChoice = { provider: 'claude', model: 'opus' };

/** The effort a new chat starts at, by its name on the settings page. A model that doesn't offer it starts at Auto. */
export const DEFAULT_EFFORT_CHOICES: { label: string; effort: Effort }[] = [
  { label: 'Auto', effort: 'auto' },
  { label: 'Off', effort: 'off' },
  { label: 'Low', effort: 'low' },
  { label: 'Medium', effort: 'medium' },
  { label: 'High', effort: 'high' },
  { label: 'Extra high', effort: 'xhigh' },
  { label: 'Max', effort: 'max' },
];

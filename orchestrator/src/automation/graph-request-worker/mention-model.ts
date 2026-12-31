import { SettingsError } from '../../configuration/orchestrator-settings/index.ts';
import type { WorkerChoice } from '../../configuration/orchestrator-settings/index.ts';
import { safeException } from '../../observability/orchestrator-logger/graph-exception.ts';
import { log } from '../../observability/orchestrator-logger/index.ts';
import type { Effort, Provider } from '../../providers/provider-types.ts';
import { isEffort, pickModel } from '../../providers/provider-utils.ts';
import type { WorkerDeps } from './types.ts';

export type MentionTarget = { provider: Provider; model: string; effort?: Effort; fast?: boolean };

const OFF = 'off';

function parseChoice(raw: unknown): WorkerChoice {
  const { provider, model, effort, fast } = (raw ?? {}) as Partial<WorkerChoice>;

  if (typeof provider !== 'string' || typeof model !== 'string') {
    throw new SettingsError('"worker" needs a provider and a model, or null');
  }

  return {
    provider,
    model,
    ...(provider === 'codex' && fast === true ? { fast } : {}),
    ...(isEffort(effort) ? { effort } : {}),
  };
}

/** The model that answers @ai, kept ready by its provider before a question comes. */
export class MentionModel {
  readonly #dependencies: Pick<WorkerDeps, 'settings' | 'turns'>;
  #revision = 0;

  constructor(dependencies: Pick<WorkerDeps, 'settings' | 'turns'>) {
    this.#dependencies = dependencies;
  }

  /** Null: off, or the model you chose isn't available. */
  async target(): Promise<MentionTarget | null> {
    const choice = await this.#dependencies.settings.worker();
    return choice === null ? null : pickModel(this.#dependencies.turns.providers(), choice);
  }

  async set(raw: unknown): Promise<WorkerChoice | null> {
    const choice = raw === null || raw === OFF ? null : parseChoice(raw);

    if (choice && !(await pickModel(this.#dependencies.turns.providers(), choice))) {
      throw new SettingsError(`${choice.provider} ${choice.model} isn't available`);
    }

    await this.#dependencies.settings.setWorker(choice);
    this.warm();
    return choice;
  }

  warm(): void {
    void this.#prepare().catch((error: unknown) => log.warn('Could not prewarm @ai', safeException(error)));
  }

  async #prepare(): Promise<void> {
    this.#revision += 1;
    const revision = this.#revision;
    const choice = await this.#dependencies.settings.worker();
    const providers = this.#dependencies.turns.providers();
    const selected = providers.find((provider) => provider.id === choice?.provider);

    // What the others kept ready is no longer needed.
    const others = providers.filter((provider) => provider !== selected);
    await Promise.all(others.map(async (provider) => provider.prepareWorker?.()));
    if (!choice || !selected || revision !== this.#revision) return;

    const target = await pickModel([selected], choice);
    if (revision !== this.#revision) return;

    await selected.prepareWorker?.(target ? { model: target.model, effort: target.effort ?? 'auto' } : undefined);
  }
}

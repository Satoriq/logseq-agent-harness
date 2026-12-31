import type { ModelControls } from '../model-controls/index.ts';
import type { ViewDeps } from './types.ts';
export class FilterWarmup {
  #preparedFilter = '';
  reset() {
    this.#preparedFilter = '';
  }
  // A blank tab has no stored chat until its first send. Warm the CLI without creating one.
  prepare(services: ViewDeps['services'], controls: ModelControls): void {
    const { orchestrator, providers } = services;
    if (!orchestrator) return;

    const { providerId, search } = controls;
    const settings = search?.settings;

    if (
      !search ||
      !settings?.filterResults ||
      !['codex', 'claude'].includes(settings.filterProvider) ||
      !providers().some((provider) => provider.id === providerId && provider.locality === 'cloud')
    ) {
      this.#preparedFilter = '';
      return;
    }

    const key = JSON.stringify([providerId, settings.filterProvider, settings.filterModel, settings.filterEffort]);
    if (key === this.#preparedFilter) return;

    this.#preparedFilter = key;
    void orchestrator.prepareFilter(providerId, search).catch(() => {
      if (this.#preparedFilter === key) this.#preparedFilter = '';
    });
  }
}

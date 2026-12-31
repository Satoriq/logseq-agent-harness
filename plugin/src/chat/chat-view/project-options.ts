import { orchestratorServiceOf } from './chat-dialogs.ts';
import type { Tab } from '../../workspace/tab-layout/index.ts';
import type { ChosenModel } from '../investigations-dialog/index.ts';
import type { ComposerOptions } from './composer.ts';
import type { ViewCallbacks, ViewServices } from './types.ts';

type ChosenIds = { readonly providerId: string; readonly modelId: string };
type ProjectSource = { tab: Tab; controls: ChosenIds; services: ViewServices; callbacks: ViewCallbacks };

/** What the chat would use now. Null when nothing is chosen, or when the Orchestrator isn't what runs it. */
export function orchestratorModel(
  { providerId, modelId }: ChosenIds,
  services: Pick<ViewServices, 'engine' | 'providers'>,
): ChosenModel {
  if (services.engine === 'plugin' || !providerId || !modelId) return null;

  const models = services.providers().find(({ id }) => id === providerId)?.models;
  const label = models?.find(({ id }) => id === modelId)?.label ?? modelId;
  return { provider: providerId, model: modelId, label };
}

export function projectOptions({ tab, controls, services, callbacks }: ProjectSource): ComposerOptions['project'] {
  const { onChange, onOtherProject } = callbacks;
  return {
    prompts: services.editor.openGoals ? orchestratorServiceOf(services) : null,
    meetingModels: () => ({
      providers: services.providers().filter(({ id }) => services.routeForProvider?.(id) !== 'plugin'),
      defaults: services.prefs.get(),
    }),
    port: services.projects,
    tab,
    onChange,
    onOtherProject,
    model: () => orchestratorModel(controls, services),
  };
}

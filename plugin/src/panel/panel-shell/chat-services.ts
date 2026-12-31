import type { ViewServices } from '../../chat/chat-view/types.ts';
import type { Engine, Engines } from './engines.ts';
import { optionalServices } from './optional-services.ts';
import type { PanelDeps } from './types.ts';

type ChatServiceOptions = { engine: Engine; engines: Engines; credits: () => boolean };

/** What every chat gets, whatever its engine. */
export function chatServices(dependencies: PanelDeps, { engine, engines, credits }: ChatServiceOptions): ViewServices {
  const { doc, orchestrator, orchestratorSetup, orchestratorProbe, editor, prefs, pluginEngine } = dependencies;
  const isLocal = engine === 'plugin';
  return {
    ...(isLocal ? { engine } : {}),
    orchestrator: (isLocal ? pluginEngine?.asOrchestratorClient() : undefined) ?? orchestrator,
    credits,
    doc,
    orchestratorService: orchestrator,
    orchestratorSetup,
    orchestratorProbe,
    editor,
    prefs,
    ...optionalServices(dependencies),
    providers: () => engines.providers,
    refreshModels: () => engines.refreshModels(),
    routeForProvider: (provider) => engines.engineFor(provider),
  };
}

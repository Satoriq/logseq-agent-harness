import type { ViewServices } from '../../chat/chat-view/types.ts';
import type { Engine, Engines } from './engines.ts';
import { optionalServices } from './optional-services.ts';
import type { PanelDeps } from './types.ts';

type ChatServiceOptions = { engine: Engine; engines: Engines; credits: () => boolean };

/** What every chat gets, whatever its engine. */
export function chatServices(dependencies: PanelDeps, { engine, engines, credits }: ChatServiceOptions): ViewServices {
  const { doc, bridge, bridgeSetup, bridgeProbe, editor, prefs, pluginEngine } = dependencies;
  const isLocal = engine === 'plugin';
  return {
    ...(isLocal ? { engine } : {}),
    bridge: (isLocal ? pluginEngine?.asBridgeClient() : undefined) ?? bridge,
    credits,
    doc,
    bridgeService: bridge,
    bridgeSetup,
    bridgeProbe,
    editor,
    prefs,
    ...optionalServices(dependencies),
    providers: () => engines.providers,
    refreshModels: () => engines.refreshModels(),
    routeForProvider: (provider) => engines.engineFor(provider),
  };
}

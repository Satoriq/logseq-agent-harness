import type { ApiKeySettingsOptions } from '../settings/api-key-settings/index.ts';
import { logseqEditor } from './logseq-editor-port.ts';
import { currentOrchestratorClient } from './logseq-host.ts';

const NO_ORCHESTRATOR = 'The Orchestrator is not set up.';

/** API keys go straight to the Orchestrator, which keeps them in the system's password store; Logseq's settings never hold one. */
export function apiKeySettings(changed: () => void): ApiKeySettingsOptions {
  const orchestrator = currentOrchestratorClient();

  const change = async <Keys>(send: (() => Promise<Keys>) | undefined): Promise<Keys> => {
    if (!send) throw new Error(NO_ORCHESTRATOR);

    const keys = await send();
    changed();
    return keys;
  };

  return {
    list: orchestrator && (() => orchestrator.apiKeys()),
    save: (provider, key) => change(orchestrator ? () => orchestrator.saveApiKey(provider, key) : undefined),
    remove: (provider) => change(orchestrator ? () => orchestrator.removeApiKey(provider) : undefined),
    openLink: logseqEditor.openExternal,
  };
}

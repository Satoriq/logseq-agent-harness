import type { ApiKeySettingsOptions } from '../settings/api-key-settings/index.ts';
import { logseqEditor } from './logseq-editor-port.ts';
import { currentBridgeClient } from './logseq-host.ts';

const NO_BRIDGE = 'The Bridge is not set up.';

/** API keys go straight to the Bridge, which keeps them in the system's password store; Logseq's settings never hold one. */
export function apiKeySettings(changed: () => void): ApiKeySettingsOptions {
  const bridge = currentBridgeClient();

  const change = async <Keys>(send: (() => Promise<Keys>) | undefined): Promise<Keys> => {
    if (!send) throw new Error(NO_BRIDGE);

    const keys = await send();
    changed();
    return keys;
  };

  return {
    list: bridge && (() => bridge.apiKeys()),
    save: (provider, key) => change(bridge ? () => bridge.saveApiKey(provider, key) : undefined),
    remove: (provider) => change(bridge ? () => bridge.removeApiKey(provider) : undefined),
    openLink: logseqEditor.openExternal,
  };
}

import type { ConnectedAppsCardOptions } from '../settings/connected-apps-card/index.ts';
import { logseqEditor } from './logseq-editor-port.ts';
import { bridgeWindow, currentBridgeClient } from './logseq-host.ts';

/** The Bridge can be set up or replaced while the settings page is open, so each request asks for it again. */
export function connectedAppsSettings(doc: Document): ConnectedAppsCardOptions {
  return {
    doc,
    otherWindow: () => bridgeWindow.other,
    client: () => currentBridgeClient()?.connectedApps ?? null,
    openLink: logseqEditor.openExternal,
  };
}

import type { McpServersPort } from '../chat/mcp-picker/types.ts';
import type { McpServerSettingsOptions } from '../settings/mcp-server-settings/index.ts';
import type { McpServerClient } from '../transport/bridge-client/mcp-server-client.ts';
import { logseqEditor } from './logseq-editor-port.ts';
import { currentBridgeClient } from './logseq-host.ts';

const NO_BRIDGE = 'Set up the Bridge first: it connects to the servers.';

/** The Bridge can be set up or replaced while a chat is open, so each click asks for it again. */
function servers(): McpServerClient {
  const bridge = currentBridgeClient();
  if (!bridge) throw new Error(NO_BRIDGE);

  return bridge.mcpServers;
}

/** The + menu's MCP servers. Addresses and tokens go straight to the Bridge, like API keys. */
export const bridgeMcpServers: McpServersPort = {
  list: async () => servers().list(),
  add: async (server) => servers().add(server),
  change: async (id, action) => servers().change(id, action),
  signInProgress: async (id) => servers().signInProgress(id),
  cancelSignIn: async (id) => servers().cancelSignIn(id),
  openLink: logseqEditor.openExternal,
  openSettings: logseqEditor.openPluginSettings,
};

export function mcpServerSettings(): McpServerSettingsOptions {
  const client = currentBridgeClient()?.mcpServers;
  return {
    list: client ? () => client.list() : null,
    change: async (id, action) => (await servers().change(id, action)).servers,
  };
}

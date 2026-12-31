import type { McpServersPort } from '../chat/mcp-picker/types.ts';
import type { McpServerSettingsOptions } from '../settings/mcp-server-settings/index.ts';
import type { McpServerClient } from '../transport/orchestrator-client/mcp-server-client.ts';
import { logseqEditor } from './logseq-editor-port.ts';
import { currentOrchestratorClient } from './logseq-host.ts';

const NO_ORCHESTRATOR = 'Set up the Orchestrator first: it connects to the servers.';

/** The Orchestrator can be set up or replaced while a chat is open, so each click asks for it again. */
function servers(): McpServerClient {
  const orchestrator = currentOrchestratorClient();
  if (!orchestrator) throw new Error(NO_ORCHESTRATOR);

  return orchestrator.mcpServers;
}

/** The + menu's MCP servers. Addresses and tokens go straight to the Orchestrator, like API keys. */
export const orchestratorMcpServers: McpServersPort = {
  list: async () => servers().list(),
  add: async (server) => servers().add(server),
  change: async (id, action) => servers().change(id, action),
  signInProgress: async (id) => servers().signInProgress(id),
  cancelSignIn: async (id) => servers().cancelSignIn(id),
  openLink: logseqEditor.openExternal,
  openSettings: logseqEditor.openPluginSettings,
};

export function mcpServerSettings(): McpServerSettingsOptions {
  const client = currentOrchestratorClient()?.mcpServers;
  return {
    list: client ? () => client.list() : null,
    change: async (id, action) => (await servers().change(id, action)).servers,
  };
}

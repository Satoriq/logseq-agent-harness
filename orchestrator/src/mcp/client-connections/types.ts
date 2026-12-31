import { CHATGPT_APP, CONNECTED_APPS } from '../../../../core/src/contracts/connected-apps.ts';
import type { ConnectedAppId } from '../../../../core/src/contracts/connected-apps.ts';
import type { GraphPlace } from '../../tools/graph-read-tools.ts';
import type { ClientPlace } from './client-config-files.ts';

export { CHATGPT_APP as CHATGPT_CLIENT, CONNECTED_APPS as MCP_CLIENTS };
/** The one entry of an app from before each graph had its own. */
export const OLD_SERVER_NAME = 'logseq-ai';

export type McpClientName = ConnectedAppId;
/** ChatGPT's site has no config file here. OpenAI's tunnel program starts our adapter for it (chatgpt-tunnel/). */
export type ConfiguredClientName = Exclude<McpClientName, typeof CHATGPT_APP>;

export type ServerEntry = { command: string; args: string[]; env?: Record<string, string> };
/** What an app starts to reach this Orchestrator. */
export type AdapterProgram = {
  node: string;
  script: string;
  /** Written into the app's config, for a runtime that needs a variable to act as Node. */
  runtimeEnvironment?: Record<string, string>;
};
export type RepairClientOptions = ClientPlace & AdapterProgram & { tokensFile: string };
export type ConnectClientOptions = RepairClientOptions & { graph: GraphPlace };
/** Without `server`, every connection of the app ends. */
export type DisconnectClientOptions = ClientPlace & { tokensFile: string; server?: string | undefined };

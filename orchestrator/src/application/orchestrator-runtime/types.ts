import type { LexicalLookup } from '../../../../core/src/tools/graph-read-contracts.ts';
import type { ChatMemory } from '../../memory/chat-memory/index.ts';
import type { Server } from 'node:http';
import type { Approvals } from '../../approvals/approval-queue/index.ts';
import type { ChatStore } from '../../chats/chat-store/index.ts';
import type { TurnRunner } from '../../chats/turn-runner/index.ts';
import type { OrchestratorConfig, DataPaths } from '../../configuration/orchestrator-configuration/index.ts';
import type { ConnectedWindow } from '../../configuration/connected-window/index.ts';
import type { GraphPort, PageBatchPort } from '../../../../core/src/contracts/graph-port.ts';
import type { GNode, PropertyInfo } from '../../../../core/src/graph/graph-entities.ts';
import type { ConnectedApps } from '../../mcp/connected-apps/index.ts';
import type { McpEndpoint } from '../../mcp/mcp-endpoint/index.ts';
import type { PrivacyRules } from '../../policy/privacy-levels/index.ts';
import type { Policy } from '../../policy/privacy-policy/index.ts';
import type { CheckProviderKey } from './api-key-store.ts';
import type { Secrets } from '../../security/keychain-secrets/index.ts';
import type { PanelPairing } from '../../security/panel-pairing/index.ts';
import type { Tokens } from '../../security/token-authentication/index.ts';
import type { GraphGuardPort } from '../../tools/graph-read-tools.ts';
import type { GraphActions } from '../../tools/graph-write-tools/index.ts';
import type { LocalTool } from '../../tools/tool-runner/index.ts';
import type { ToolDef } from '../../tools/tool-contracts/index.ts';
import type { MemoryPage } from '../../memory/memory-page/index.ts';
import type { LogseqCli } from '../../tools/logseq-cli/index.ts';
import type { AgentController } from '../../automation/login-agent/index.ts';
import type { HelperAppControl } from '../../automation/helper-app/index.ts';
import type { HelperSupervisorControl } from '../../automation/helper-app/helper-supervisor.ts';
import type { MicrophoneLauncherControl } from '../../automation/microphone-launcher/index.ts';
import type { GraphAssets } from '../../graph/graph-assets/index.ts';

/** The graph-facing services shared by the orchestrator's command and HTTP entry points. */
export type Graph = {
  lexical?: LexicalLookup;
  /** The local CLI adapter used for graph operations. */
  cli: LogseqCli;
  reader: GraphPort<GNode, PropertyInfo> & PageBatchPort<GNode>;
  policy: Policy;
  guard: GraphGuardPort;
  tools: ToolDef[];
  /** The AI's memory page (config "memoryPage"); absent = no memory. */
  memory?: MemoryPage;
  /** Saving a chat and posting a reply. Absent when writes aren't wired. */
  actions?: GraphActions;
  /** Write tools only local models get. */
  localTools?: LocalTool[];
  /** The lists in the plugin settings. Absent without a data folder. */
  privacy?: PrivacyRules;
  /** Bounded local assets from the graph the Logseq plugin has reported. */
  assets?: GraphAssets;
};

export type Runtime = {
  chatMemory?: ChatMemory;
  server: Server;
  busy: () => boolean;
  turns: TurnRunner;
  store: ChatStore;
  mcp: McpEndpoint;
  approvals: Approvals;
  /** Listens on 127.0.0.1:<port> (0 = any free port) and returns the port. */
  listen: (port: number) => Promise<number>;
};

export type RuntimeOptions = {
  config: OrchestratorConfig;
  paths: DataPaths;
  tokens: Tokens;
  graph?: Graph;
  /** The data folder of the configured graph; the default one when left out. */
  graphRoot?: string | null;
  secrets?: Secrets;
  /** Tests answer here, so a made-up key never goes to a real provider. */
  checkApiKey?: CheckProviderKey;
  /** Present only for the normal orchestrator CLI: tests and embedded runtimes expose no OS controls. */
  agentControl?: AgentController;
  beginRequest?: () => () => void;
  connectedApps?: ConnectedApps;
  microphoneLauncher?: MicrophoneLauncherControl;
  helperApp?: HelperAppControl;
  helperSupervisor?: HelperSupervisorControl;
  pairing?: PanelPairing;
  /** The one Logseq window that this Orchestrator works for. */
  connectedWindow?: ConnectedWindow;
};

/** What only the normal Orchestrator CLI passes in. */
export type SystemControls = Pick<
  RuntimeOptions,
  | 'agentControl'
  | 'connectedApps'
  | 'connectedWindow'
  | 'microphoneLauncher'
  | 'helperApp'
  | 'helperSupervisor'
  | 'pairing'
>;

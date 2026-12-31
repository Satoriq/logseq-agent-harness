import type { SummaryState } from '../../../../core/src/contracts/journal-summaries.ts';
import type { ChatMeta, EditorPort, Prefs, ProviderInfo } from '../../contracts/plugin-contracts';
import type { BridgeClient, ConnState } from '../../transport/bridge-client/index';
import type { Usage } from '../../shared/usage-summary/index';
import type { BridgeServiceControls } from '../../app/bridge-service/types';
import type { BridgeSetupCommands } from '../../app/bridge-setup';
import type { BridgeProbe } from '../../app/logseq-bridge-client';
import type { PluginEngineChatClient } from '../../app/plugin-engine-chat-client';
import type { ModelChoice } from '../../shared/popup-menu';
import type { DictationPort } from '../dictation-button/types';
import type { KrakenSettingsPort } from '../kraken-settings-dialog/types.ts';
import type { McpServersPort } from '../mcp-picker/types.ts';
import type { ProjectsPort } from '../project-picker/types.ts';
import type { SkillsPort } from '../skill-picker/types.ts';
import type { PinnedAnswer } from '../../../../core/src/contracts/pinned-answers.ts';
import type { NoteSearchPurpose } from '../../../../core/src/contracts/bridge-events.ts';

export type ViewServices = {
  doc: Document;
  /** The Plugin-engine tab reuses this shell but has a deliberately smaller, local-only surface. */
  engine?: 'plugin';
  /** null when the bridge URL/token isn't configured yet. */
  bridge: BridgeClient | null;
  /** The independently configured Bridge, even when this tab itself uses native Qwen. */
  bridgeService?: BridgeClient | null;
  /** Narrow native-runtime controls used only by the Engine popup. */
  pluginEngine?: PluginEngineChatClient;
  /** Copyable user-initiated setup commands for this installed plugin folder. */
  bridgeSetup: BridgeSetupCommands;
  /** The Bridge's one-click buttons; absent where only the copyable commands work. */
  bridgeControls?: BridgeServiceControls | undefined;
  /** Detects the safe, unauthenticated health endpoint before a token is configured. */
  bridgeProbe: () => Promise<BridgeProbe>;
  editor: EditorPort;
  prefs: { get: () => Prefs; set: (preferences: Partial<Prefs>) => void };
  refreshModels?: () => Promise<boolean>;
  providers: () => ProviderInfo[];
  /** An unused tab may move between native and Bridge routes when its model changes. */
  routeForProvider?: (provider: string) => 'plugin' | 'bridge' | null;
  /** False when there are no usage credits, as far as is known. */
  credits: () => boolean;
  /**
   * Searches the panel's note index when a Bridge model calls search_knowledge.
   * Block refs only: the Bridge re-reads them through the model's privacy view.
   */
  searchNotes?: (request: {
    query: string;
    locality: 'local' | 'cloud';
    graph: string;
    purpose?: NoteSearchPurpose;
    project?: string | undefined;
    earlier?: string[] | undefined;
  }) => Promise<{ uuid: string; ordinal: number }[]>;
  /** A question is being typed: loads what its note search needs, so sending it doesn't wait for that. */
  prepareSearch?: () => void;
  /** True when this Logseq window shows the graph the Bridge reads (another window may answer). */
  showsGraph?: (bridgeGraph: string) => Promise<boolean>;
  /** Speech to text on this Mac (the voice model the settings pick); absent hides the mic. */
  dictation?: DictationPort;
  /** Kraken's settings; without them its right click opens the plugin's settings page. */
  krakenSettings?: KrakenSettingsPort;
  /** The user's skills in this graph; absent hides them in the + menu. */
  skills?: SkillsPort;
  /** The Bridge's MCP servers; absent hides them in the + menu. */
  mcpServers?: McpServersPort;
  /** The user's projects in this graph; absent hides them. */
  projects?: ProjectsPort;
};

export type ViewCallbacks = {
  onRouteChoice?: (choice: ModelChoice) => void;
  /** A started chat continues on the other engine (browser-local ↔ Bridge). */
  onHandOff?: (choice: ModelChoice) => Promise<void>;
  /** A new chat with this one's messages up to that reply, in a tab of its own. */
  onBranch: (replyId: string) => Promise<void>;
  /** The pinned answers changed, or were read again. */
  onPins?: (pins: readonly PinnedAnswer[]) => void;
  /** The journal summaries were read again, or started or stopped. */
  onSummaries?: (state: SummaryState) => void;
  /** A new chat for this project, in a tab of its own: this chat belongs to another one. */
  onOtherProject: (project: string) => void;
  /** Something the tab row shows changed, or something worth saving. */
  onChange: () => void;
  /** The selected provider changed, so provider-specific banners can refresh. */
  onProviderChange: () => void;
  onFocus: () => void;
  onChatCreated: (chat: ChatMeta) => void;
  onConn: (connection: ConnState) => void;
  onError: (error: unknown) => void;
  /** What Claude said about the plan's limit. */
  onUsage: (usage: Usage) => void;
  /** A shared preference changed here (context picker), so the other views follow. */
  onPrefs: () => void;
  onBridgeRestart: () => void;
  /** The system prompt, on the Global prompt page. */
  openRules: () => void;
};

export type ViewDeps = { services: ViewServices; callbacks: ViewCallbacks };

import type { ChatMemory } from '../../memory/chat-memory/index.ts';
import type { ApiKeyStatus, ClaudeStatus, CodexLogin } from '../../../../core/src/contracts/orchestrator-api.ts';
import type { Approvals } from '../../approvals/approval-queue/index.ts';
import type { Worker } from '../../automation/graph-request-worker/index.ts';
import type { Jobs } from '../../automation/jobs/index.ts';
import type { TaskJobs } from '../../automation/jobs/task-jobs/index.ts';
import type { ChatMeta, ChatStore } from '../../chats/chat-store/index.ts';
import type { TurnRunner } from '../../chats/turn-runner/index.ts';
import type { ChatProjects } from '../../chats/turn-runner/chat-project.ts';
import type { NoteForgetter } from '../../memory/forget-note.ts';
import type { ProjectImporter } from '../../projects/project-importer.ts';
import type { JournalSummaries } from '../../journal-summaries/index.ts';
import type { PinnedAnswers } from '../../pinned-answers/index.ts';
import type { InvestigationRunner } from '../../investigations/investigation-runner.ts';
import type { ProjectConnections } from '../../projects/project-connections.ts';
import type { SkillReader } from '../../chats/turn-runner/picked-skills.ts';
import type { Settings } from '../../configuration/orchestrator-settings/index.ts';
import type { McpEndpoint } from '../../mcp/mcp-endpoint/index.ts';
import type { ConnectedApps } from '../../mcp/connected-apps/index.ts';
import type { McpServers } from '../../mcp/server-connections/index.ts';
import type { AuditLog } from '../../observability/audit-log/index.ts';
import type { PrivacyRules } from '../../policy/privacy-levels/index.ts';
import type { Instructions } from '../../prompts/custom-instructions.ts';
import type { PanelPairing } from '../../security/panel-pairing/index.ts';
import type { Tokens } from '../../security/token-authentication/index.ts';
import type { Consult } from '../../tools/cloud-consultation/index.ts';
import type { EditorActions } from '../../tools/editor-actions.ts';
import type { PanelNoteSearch } from '../../rag/panel-note-search.ts';
import type { AgentController } from '../../automation/login-agent/index.ts';
import type { HelperAppControl } from '../../automation/helper-app/index.ts';
import type { HelperSupervisorControl } from '../../automation/helper-app/helper-supervisor.ts';
import type { ConnectedWindow } from '../../configuration/connected-window/index.ts';
import type { PanelStateStore } from '../../configuration/panel-state/index.ts';
import type { MicrophoneLauncherControl } from '../../automation/microphone-launcher/index.ts';
import type { GraphAssets } from '../../graph/graph-assets/index.ts';
import type { CodexStatus } from '../../providers/codex-locator/index.ts';

export type { ApiKeyStatus } from '../../../../core/src/contracts/orchestrator-api.ts';
export type ApiKeys = {
  list: () => Promise<ApiKeyStatus[]>;
  save: (providerId: string, key: string) => Promise<'saved' | 'unknown' | 'invalid' | 'refused' | 'failed'>;
  remove: (providerId: string) => Promise<'removed' | 'unknown' | 'failed'>;
};

export type ServerDeps = {
  port: number;
  allowedOrigins: readonly string[];
  tokens: Tokens;
  store: ChatStore;
  turns: TurnRunner;
  /** MCP endpoint for `claude -p` (per-process tokens). Optional so tests can omit it. */
  mcp?: McpEndpoint;
  approvals?: Approvals;
  /** Your own instructions for the AI. Optional so tests can omit it. */
  instructions?: Instructions;
  /** Settings from the panel. Optional so tests can omit it. */
  chatMemory?: ChatMemory;
  settings?: Settings;
  /** Which cloud model a local model may ask. Optional so tests can omit it. */
  consult?: Consult;
  /** The user's skills and projects, for the Logseq AI app's menus. Optional so tests can omit them. */
  skills?: Pick<SkillReader, 'list'>;
  projects?: Pick<ChatProjects, 'list'>;
  /** What connected apps may do with each project. Optional so tests can omit it. */
  projectConnections?: ProjectConnections;
  /** MCP servers whose tools chats can use. Optional so tests can omit it. */
  mcpServers?: McpServers;
  /** Forgets one note and the copies the user picks. */
  forgetter?: NoteForgetter | undefined;
  /** Brings files into a project. */
  importer?: ProjectImporter | undefined;
  /** Works on questions over many notes. */
  investigator?: InvestigationRunner | undefined;
  /** Answers that are watched. */
  pins?: PinnedAnswers | undefined;
  /** Writes the summaries of the journal. */
  summaries?: JournalSummaries | undefined;
  /** @ai requests in your notes. Optional so tests can omit it. */
  worker?: Worker;
  /** What runs by itself. Optional so tests can omit it. */
  jobs?: Jobs | undefined;
  /** The user's own tasks with the tag #job. Optional so tests can omit it. */
  taskJobs?: TaskJobs | undefined;
  /** API keys for the API providers, kept in the macOS Keychain. Never returned, only whether set. */
  apiKeys?: ApiKeys;
  /** Which Codex the orchestrator runs (the ChatGPT extension's or the standalone CLI) and what's installed. */
  claudeStatus?: () => Promise<ClaudeStatus>;
  codex?: {
    status: () => Promise<CodexStatus>;
    plan?: () => Promise<string | undefined>;
    login?: (path: string) => Promise<CodexLogin>;
  };
  /** Local semantic index and setup controls. */
  /** search_knowledge requests waiting for the panel's answer. */
  noteSearch?: PanelNoteSearch;
  /** Plugin-only: connects the user's other AI apps. Absent in tests and one-off orchestrators. */
  connectedApps?: ConnectedApps;
  /** Fixed, plugin-only controls for the orchestrator's macOS login agent. */
  agentControl?: AgentController;
  beginRequest?: () => () => void;
  /** Gives the panel its token for a one-time secret. Absent in tests and one-off orchestrators. */
  pairing?: PanelPairing;
  /** Plugin-only: builds the macOS Logseq + Mic launcher and puts it in the Dock in Logseq's place. */
  microphoneLauncher?: MicrophoneLauncherControl;
  /** Plugin-only: downloads, checks and builds the Logseq AI helper app from the pinned Electron, or removes it. */
  helperApp?: HelperAppControl;
  /** Plugin-only: starts, restarts, shows and stops the installed helper app, and carries its event stream. */
  helperSupervisor?: HelperSupervisorControl;
  /** The tabs and preferences the panel in Logseq shares with the one in the Logseq AI app. */
  panelState?: PanelStateStore;
  /** The one Logseq window that gets answers. Optional so tests can omit it. */
  connectedWindow?: ConnectedWindow;
  /** Starts saving a chat to a page and returns how many messages are new. Optional so tests can omit it. */
  saveChat?: (chat: ChatMeta) => Promise<number>;
  /** Takes back a change that offered Undo; false when it isn't known any more. Optional so tests can omit it. */
  undoChange?: (approvalId: string) => Promise<boolean>;
  /** Looks for the graph Logseq has open now, or verifies a plugin-reported active graph. */
  followGraph?: (expectedGraph?: string, root?: string | null) => Promise<void>;
  /** Active-graph notifications and plugin settings share the last verified selection. */
  followActiveGraph?: (graph?: string, root?: string | null) => Promise<void>;
  /** The graph name confirmed by GraphGuard after following the app. */
  graphName?: () => string | null;
  /** The data folder that graph is in; null is the default one. */
  graphRoot?: () => string | null;
  /** In-memory reader for standard local assets belonging to the active graph. */
  graphAssets?: GraphAssets;
  /** The lists in the plugin settings. Optional so tests can omit it. */
  privacy?: PrivacyRules;
  /** The AI can write to the configured graph at all. */
  writable?: boolean;
  /** Title of the AI's memory page, for the panel's link (null = memory off). */
  memoryPage?: string | null;
  audit?: AuditLog;
  /** Completion channel for approved plugin-only editor actions. */
  editorActions?: EditorActions;
  /** LaunchAgent diagnostics live here. Old lines mentioning a deleted chat are scrubbed too. */
  logsDir?: string;
};

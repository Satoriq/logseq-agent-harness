/** Allow/deny rules, e.g. "tag:private", "page:Diary", "journal:..2025-12-31". */
export type PolicyConfig = {
  deny: string[];
  allow: string[];
};

export type AutoApplyMode = 'none' | 'additions' | 'own' | 'all';
export type ReadPropertiesMode = 'names' | 'values' | 'off';

export type OrchestratorConfig = {
  /** Port on 127.0.0.1. The orchestrator never listens on any other address. */
  port: number;
  /** Exact Origin values allowed to call the orchestrator (the plugin's origin). */
  allowedOrigins: string[];
  /** Absolute path of the `logseq` CLI. */
  logseqBin: string;
  /** Absolute path of the `claude` CLI. */
  claudeBin: string;
  /** `codex` on PATH, or an absolute path to the Codex CLI. */
  codexBin: string;
  /** Graph the tools read. null = the CLI's current graph. */
  graph: string | null;
  /** Fallback before first startup discovers every local graph; later the settings-page list is authoritative. */
  writeGraphs: string[];
  /** Per graph: which approved-write kinds skip the card. */
  autoApply: Record<string, AutoApplyMode>;
  /** Tag put on the top block of whatever the AI writes. */
  aiTag: string;
  /** Page the AI keeps its memory on. null = no memory. */
  memoryPage: string | null;
  /** What reads show of block properties unless the model asks for them. */
  readProperties: ReadPropertiesMode;
  cliTimeoutMs: number;
  cliConcurrency: number;
  /** Pass --restricted to claude (no user/project settings, no code tools). */
  claudeRestricted: boolean;
  /** Allow Claude's web search from the panel's per-chat globe. */
  webSearch: boolean;
  /** Ollama on this Mac: http://127.0.0.1:<port> only. */
  ollamaUrl: string;
  /** Context size sent with every request to Ollama, in tokens. */
  ollamaContext: number;
  /** Extra model ids per API provider, for models newer than the built-in list. */
  apiModels: Record<string, string[]>;
  policy: PolicyConfig;
};

export type DataPaths = {
  root: string;
  config: string;
  secrets: string;
  tokens: string;
  mcpClients: string;
  projectConnections: string;
  /** MCP servers whose tools chats can use. Their tokens are in the password store. */
  mcpServers: string;
  /** The id of the user's tunnel to ChatGPT. Its key is in the password store. */
  chatgptTunnel: string;
  /** The folder with OpenAI's tunnel program, which the Orchestrator downloads. */
  tunnelProgram: string;
  chats: string;
  audit: string;
  /** Content-free per-turn timing and usage records. */
  traces: string;
  logs: string;
  run: string;
  claudeCwd: string;
  /** Empty working directory for Codex turns. It also marks which saved Codex sessions are the orchestrator's. */
  codexCwd: string;
  doctor: string;
  /** Your own instructions for the AI (edited in the panel). */
  instructions: string;
  /** The default system prompt, once you've edited it. */
  rules: string;
  /** The same for the other two system prompts: each keeps its own edit. */
  companionAndTasksRules: string;
  tasksRules: string;
  /** The Local, Cloud and None lists from the plugin settings. */
  privacy: string;
  chatMemory: string;
  memorySuggestions: string;
  memoryBackup: string;
  settings: string;
  /** @ai requests and their drafts. */
  jobs: string;
  /** What the user set up to run by itself: instructions, times and past runs. */
  scheduledJobs: string;
  /** Runs of the user's own tasks with the tag #job. Ids, statuses and times. */
  taskJobs: string;
  /** Which blocks came from an imported file: ids and fingerprints. */
  imports: string;
  /** How far each investigation is: ids and fingerprints. */
  investigations: string;
  /** Answers the user pinned, one file each. */
  pinnedAnswers: string;
  /** Which weeks and months of the journal are summarized: ids and fingerprints. */
  journalSummaries: string;
  /** The tabs and preferences shared between the panel in Logseq and the Logseq AI app. */
  panelState: string;
  /** The Logseq window that the Orchestrator works for, and its graph. */
  connectedWindow: string;
};

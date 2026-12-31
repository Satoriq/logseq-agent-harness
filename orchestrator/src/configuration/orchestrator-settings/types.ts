import type { AutoApprove } from '../../../../core/src/contracts/orchestrator-settings.ts';

export type {
  AdvancedGraphTools,
  AppAccess,
  AutoApprove,
  ModelChoice,
  SandboxChoice,
} from '../../../../core/src/contracts/orchestrator-settings.ts';

export type StoredSettings = {
  autoApprove?: unknown;
  advancedGraphTools?: unknown;
  /** The list used for a graph the panel hasn't sent its own list for. */
  bannedWords?: unknown;
  /** Graph name → the banned words the panel keeps for it. */
  graphBannedWords?: unknown;
  workLimits?: unknown;
  apiTimeoutMinutes?: unknown;
  consult?: unknown;
  worker?: unknown;
  workerAuto?: unknown;
  /** Graph name → what tasks with the tag #job may do. */
  taskJobs?: unknown;
  appAccess?: unknown;
  aiTagEnabled?: unknown;
  aiTagName?: unknown;
  /** Every name a graph got the tag under. */
  aiTagsUsed?: unknown;
  workerWeb?: unknown;
  sandbox?: unknown;
  claudeSource?: unknown;
  codexSource?: unknown;
  memoryWords?: unknown;
  chatMemory?: unknown;
  /** Whether @ai and jobs may read the saved chats. */
  chatHistory?: unknown;
  claudeGoal?: unknown;
  modePrompts?: unknown;
  /** The system prompt the user chose. */
  systemPrompt?: unknown;
  memoryAuto?: unknown;
  acceptedTerms?: unknown;
};

/** The settings file, as one group of settings sees it. `update` runs alone, after every earlier write. */
export type SettingsFile = {
  read: () => Promise<StoredSettings>;
  update: (patch: (current: StoredSettings) => StoredSettings) => Promise<void>;
};

export type SettingsOptions = {
  file: string;
  graph: string | null;
  fallback: (graph: string | null) => AutoApprove;
};

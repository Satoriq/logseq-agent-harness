import type { AutoApprove } from '../../../../core/src/contracts/bridge-settings.ts';

export type {
  AdvancedGraphTools,
  AppAccess,
  AutoApprove,
  ModelChoice,
  SandboxChoice,
} from '../../../../core/src/contracts/bridge-settings.ts';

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
  appAccess?: unknown;
  aiTagEnabled?: unknown;
  workerWeb?: unknown;
  sandbox?: unknown;
  claudeSource?: unknown;
  codexSource?: unknown;
  memoryWords?: unknown;
  chatMemory?: unknown;
  memoryAuto?: unknown;
};

export type SettingsOptions = {
  file: string;
  graph: string | null;
  fallback: (graph: string | null) => AutoApprove;
};

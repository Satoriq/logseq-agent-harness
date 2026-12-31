/** Orchestrator settings the panel reads and changes (`/v1/settings`). */
export type AutoApprove = { writes: boolean; edits: boolean; deletes: boolean };

/** The changes a connected app (Claude Desktop, Codex, Claude Code) makes without a card. Each starts at false: ask. */
export type AppAccess = { add: boolean; edit: boolean; delete: boolean; import: boolean };

/** Whether replies to @ai and jobs may read the saved chats. */
export type ChatHistoryAccess = { mentions: boolean; jobs: boolean };

export const ASK_FOR_ALL: AppAccess = { add: false, edit: false, delete: false, import: false };

/** Deliberately powerful graph reads. Kept per graph, disabled unless the user opts in. */
export type AdvancedGraphTools = { enabled: boolean; localOnly: boolean };

/** Claude Code's own sandbox settings, by their names there. */
export type SandboxChoice = {
  enabled: boolean;
  failIfUnavailable: boolean;
  allowUnsandboxedCommands: boolean;
  autoAllowBashIfSandboxed: boolean;
};

/** A provider and one of its models: who a local model may ask, or answers @ai. */
export type ModelChoice = { provider: string; model: string };

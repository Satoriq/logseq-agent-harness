import type {
  McpServerAction,
  McpServersReply,
  McpServerStatus,
  McpSignInProgress,
  NewMcpServer,
} from '../../../../core/src/contracts/mcp-servers.ts';

/** The MCP servers of the Orchestrator, as the + menu uses them. Absent where the panel may not change them. */
export type McpServersPort = {
  list: () => Promise<McpServerStatus[]>;
  add: (server: NewMcpServer) => Promise<McpServersReply>;
  change: (id: string, action: McpServerAction) => Promise<McpServersReply>;
  signInProgress: (id: string) => Promise<McpSignInProgress>;
  cancelSignIn: (id: string) => Promise<void>;
  /** Opens a page in the user's browser. */
  openLink: (url: string) => void;
  /** Where servers are removed. */
  openSettings: () => void;
};

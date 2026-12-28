import type { AuditPort } from '../../../../core/src/contracts/audit.ts';
import type { McpServers } from '../../mcp/server-connections/index.ts';
import type { AllowedServers } from './allowed-servers.ts';

export type McpServerToolsDependencies = {
  servers: McpServers;
  audit: AuditPort;
  /** The user's banned words, read fresh for every call. */
  bannedWords: () => Promise<readonly string[]>;
};

export type McpCallDependencies = McpServerToolsDependencies & { allowedServers: AllowedServers };

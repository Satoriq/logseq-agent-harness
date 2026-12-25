import type { PromptView } from '../../../../core/src/contracts/prompt-view.ts';
import type { CodexSession, ImageAttachment } from '../../chats/chat-store/index.ts';
import type { McpSession } from '../../mcp/mcp-endpoint/index.ts';
import type { TurnResult } from '../provider-types.ts';
import type { CodexTurnFiles } from './turn-files.ts';

/** What one Codex process gets, for a chat's turn or for a subagent. */
export type PreparedRun = {
  binaryPath: string;
  /** The saved session to continue, or null for a new one. */
  session: CodexSession | null;
  system: string;
  prompt: string;
  view?: PromptView;
  images: ImageAttachment[];
  available: string[];
  access: Pick<McpSession, 'turnId' | 'passages' | 'pdfTools' | 'chatActions' | 'subagents'>;
  isSubagent?: boolean;
};

export type CodexRun = {
  isSubagent: boolean;
  binaryPath: string;
  prompt: string;
  files: CodexTurnFiles;
  mcpSession: McpSession;
  allowedTools: string[];
  /** The saved session to continue, or null for a new one. */
  session: CodexSession | null;
};

/** `isResumeFailure`: the saved session couldn't be loaded, so nothing was sent or answered. */
export type CodexOutcome = { result: TurnResult; isResumeFailure?: boolean };

import { CHAT_ACTIONS } from './chat-actions.ts';
import { messageMedia } from '../../chats/chat-store/index.ts';
import type { TurnFiles } from './turn-files.ts';
import { DEFAULT_COMPACT_SIZE } from '../../../../core/src/contracts/chat-records.ts';
import type { TurnRequest } from '../provider-types.ts';
import { claudeHelpers, MCP_TOOL_PREFIX, WEB_TOOL } from './claude-arguments.ts';
import { wantsWorkflows, WORKFLOW_TOOL } from './claude-effort.ts';
import type { ClaudeArgsOptions, ClaudeCliOptions } from './types.ts';
import { WEB_PAGE_TOOL } from './web-page-review-constants.ts';
/** A chat and its Kraken open pages: the user has the chat on screen and can answer the card. The others only search. */
const OPENS_WEB_PAGES: ReadonlySet<TurnRequest['mode']> = new Set([undefined, 'kraken']);
/** One turn's claude session: the chat's own, or a new one when there is none to resume. */
type ClaudeSession = { sessionId: string; resume: boolean };

export function turnArguments(
  turnRequest: TurnRequest,
  { subagents, web, dependencies }: { subagents: boolean; web: boolean; dependencies: ClaudeCliOptions },
): Omit<ClaudeArgsOptions, keyof TurnFiles | keyof ClaudeSession | 'sandbox'> {
  const { restricted } = dependencies;
  const { model, effort, options, messages } = turnRequest;

  const latestMessage = messages.at(-1);
  const hasMedia = latestMessage !== undefined && messageMedia(latestMessage).length > 0;
  return {
    subagents,
    allowedTools: allowedTools(turnRequest, { subagents, web, dependencies }),
    model,
    effort,
    restricted,
    web,
    compact: options?.compact ?? DEFAULT_COMPACT_SIZE,
    fast: options?.fast,
    ...(hasMedia ? { inputFormat: 'stream-json' as const } : {}),
  };
}

function allowedTools(
  turnRequest: TurnRequest,
  { subagents, web, dependencies }: { subagents: boolean; web: boolean; dependencies: ClaudeCliOptions },
): string[] {
  const { mode, effort } = turnRequest;
  const isLimited = mode !== undefined;

  return [
    ...(subagents ? ['Agent'] : []),
    ...(subagents && wantsWorkflows(effort) ? [WORKFLOW_TOOL] : []),
    ...claudeHelpers(isLimited, subagents),
    ...(isLimited ? [] : CHAT_ACTIONS.map((action) => `${MCP_TOOL_PREFIX}${action.name}`)),
    ...(web && OPENS_WEB_PAGES.has(mode) ? [WEB_PAGE_TOOL] : []),
    ...dependencies.toolNames(mode, subagents).map((toolName) => `${MCP_TOOL_PREFIX}${toolName}`),
    ...(web ? [WEB_TOOL] : []),
  ];
}

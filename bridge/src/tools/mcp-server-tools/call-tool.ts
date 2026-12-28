import type { ApprovalRequest, ApprovalResponse } from '../../../../core/src/contracts/approval.ts';
import { MCP_TOOL } from '../../../../core/src/contracts/mcp-servers.ts';
import { compileBannedTerms, matchedTerms } from '../../../../core/src/policy/banned-words.ts';
import type { Locality } from '../../../../core/src/policy/privacy-policy.ts';
import { isRecord } from '../../../../core/src/shared/guards.ts';
import { sameJson } from '../../shared/json-utils.ts';
import { argString, ToolInputError } from '../tool-contracts/index.ts';
import type { ToolContext } from '../tool-contracts/index.ts';
import type { McpServer, McpTool } from '../../mcp/server-connections/index.ts';
import { framedAnswer, reviewableArguments } from './answer-frame.ts';
import { MCP_TOOL_ERROR, MCP_TOOL_TEXT, MCP_TOOLS_LIMIT } from './mcp-server-tools-constants.ts';
import { findServer, toolNamed } from './server-lookup.ts';
import type { McpCallDependencies, McpServerToolsDependencies } from './types.ts';

type PreparedCall = { server: McpServer; tool: McpTool; toolArguments: Record<string, unknown>; preview: string };

/**
 * One reviewed call: find the tool, show exactly what is sent, check again, send. Returns the text for the model.
 * In a chat where the user allowed the server, the card is shown but doesn't wait, unless the call has banned words.
 */
export async function callMcpTool(
  dependencies: McpCallDependencies,
  rawArguments: Record<string, unknown>,
  toolContext: ToolContext,
): Promise<string> {
  const { approve } = toolContext;
  if (!approve) throw new ToolInputError(MCP_TOOL_ERROR.needsPanel);

  const call = await prepareCall(dependencies, rawArguments);
  const { allowedServers } = dependencies;
  const { chatId, locality } = toolContext;
  const use = { chatId, locality, serverId: call.server.id };
  const banned = await bannedWordsIn(dependencies, call);
  const answer = await approve({
    ...callCard(call, cardWarnings(banned, locality)),
    ...reviewRules({ hasBannedWords: banned.length > 0, isAllowed: allowedServers.has(use) }),
  });
  const { decision, view } = answer;

  if (decision.decision !== 'apply') {
    toolContext.resolved?.(view, 'rejected', decision.reason ?? 'rejected');
    await recordCall({ dependencies, call, toolContext }, 'not sent');
    return MCP_TOOL_TEXT.notSent(decision.note);
  }

  if (decision.isForChat) allowedServers.allow(use);

  return sendCall({ dependencies, call, toolContext }, answer);
}

async function prepareCall(
  { servers }: McpServerToolsDependencies,
  rawArguments: Record<string, unknown>,
): Promise<PreparedCall> {
  const name = argString(rawArguments, 'server', { required: true, max: MCP_TOOLS_LIMIT.nameChars });
  const toolName = argString(rawArguments, 'tool', { required: true, max: MCP_TOOLS_LIMIT.nameChars });
  const toolArguments = rawArguments.arguments ?? {};
  if (!isRecord(toolArguments)) throw new ToolInputError(MCP_TOOL_ERROR.arguments);

  const preview = reviewableArguments(toolArguments);
  if (preview.length > MCP_TOOLS_LIMIT.argumentChars) throw new ToolInputError(MCP_TOOL_ERROR.tooLong);

  const server = await findServer(servers, name);
  return { server, tool: await toolNamed(servers, server, toolName), toolArguments, preview };
}

function callCard({ server, tool, preview }: PreparedCall, warnings: string[]): ApprovalRequest {
  return {
    tool: MCP_TOOL.call,
    title: MCP_TOOL_TEXT.cardTitle(server.name, tool.name),
    target: MCP_TOOL_TEXT.cardTarget(new URL(server.url).host),
    body: { kind: 'text', text: preview },
    warnings,
  };
}

/**
 * What a tool does and sends is unknown here, and its own "read-only" hint proves nothing. So only the user's answer
 * for this server and chat skips the wait: no setting, no "Apply all", and never for a call with banned words.
 */
function reviewRules({
  hasBannedWords,
  isAllowed,
}: {
  hasBannedWords: boolean;
  isAllowed: boolean;
}): Pick<ApprovalRequest, 'auto' | 'alwaysAsk' | 'offersChat'> {
  if (hasBannedWords) return { alwaysAsk: true };

  return isAllowed ? { auto: true } : { alwaysAsk: true, offersChat: true };
}

/** An unreadable banned list throws here, so nothing is sent without that check. */
async function bannedWordsIn(
  { bannedWords }: McpServerToolsDependencies,
  { toolArguments }: PreparedCall,
): Promise<string[]> {
  return matchedTerms(JSON.stringify(toolArguments), compileBannedTerms(await bannedWords()));
}

function cardWarnings(banned: readonly string[], locality: Locality): string[] {
  return [
    ...(locality === 'local' ? [MCP_TOOL_TEXT.privateNotes] : []),
    ...(banned.length > 0 ? [MCP_TOOL_TEXT.bannedWords(banned.join(', '))] : []),
  ];
}

type ReviewedCall = { dependencies: McpCallDependencies; call: PreparedCall; toolContext: ToolContext };

async function sendCall(reviewed: ReviewedCall, { view, decision }: ApprovalResponse): Promise<string> {
  const { dependencies, call, toolContext } = reviewed;
  const { server, tool, toolArguments } = call;
  const signals = [toolContext.signal, decision.signal].filter((signal) => signal !== undefined);

  try {
    await requireUnchanged(dependencies, call);
    const answer = await dependencies.servers.call(server, { tool, toolArguments, signal: AbortSignal.any(signals) });
    const detail = answer.isError ? MCP_TOOL_TEXT.answeredWithError : MCP_TOOL_TEXT.answered;
    toolContext.resolved?.(view, 'applied', detail(server.name));
    await recordCall(reviewed, decision.reason === 'auto' ? 'sent without asking' : 'sent');
    return framedAnswer(server.name, answer);
  } catch (error) {
    toolContext.resolved?.(view, 'failed', (error as Error).message);
    await recordCall(reviewed, 'failed');
    throw error;
  }
}

/** The card can wait for minutes: a server turned off, replaced or changed since then gets nothing. */
async function requireUnchanged(
  { servers }: McpServerToolsDependencies,
  { server, tool }: PreparedCall,
): Promise<void> {
  const current = (await servers.enabled()).find(({ id }) => id === server.id);
  const isSame = current?.url === server.url && (await servers.tools(current)).some((other) => sameJson(other, tool));
  if (!isSame) throw new ToolInputError(MCP_TOOL_ERROR.changed);
}

/** Names only: the arguments and the answer stay out of the log, like all note text. */
function recordCall({ dependencies, call, toolContext }: ReviewedCall, outcome: string): Promise<void> {
  return dependencies.audit.record({
    kind: 'consent',
    chatId: toolContext.chatId ?? 'cli',
    ...(toolContext.turnId ? { turnId: toolContext.turnId } : {}),
    tool: MCP_TOOL.call,
    locality: toolContext.locality,
    outcome: `${outcome}: ${MCP_TOOL_TEXT.callLabel(call.server.name, call.tool.name)}`,
  });
}

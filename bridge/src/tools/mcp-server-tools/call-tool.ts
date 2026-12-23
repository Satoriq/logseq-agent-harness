import type { ApprovalRequest, ApprovalResponse } from '../../../../core/src/contracts/approval.ts';
import { MCP_TOOL } from '../../../../core/src/contracts/mcp-servers.ts';
import { compileBannedTerms, matchedTerms } from '../../../../core/src/policy/banned-words.ts';
import { isRecord } from '../../../../core/src/shared/guards.ts';
import { sameJson } from '../../shared/json-utils.ts';
import { argString, ToolInputError } from '../tool-contracts/index.ts';
import type { ToolContext } from '../tool-contracts/index.ts';
import type { McpServer, McpTool } from '../../mcp/server-connections/index.ts';
import { framedAnswer, reviewableArguments } from './answer-frame.ts';
import { MCP_TOOL_ERROR, MCP_TOOL_TEXT, MCP_TOOLS_LIMIT } from './mcp-server-tools-constants.ts';
import { findServer, toolNamed } from './server-lookup.ts';
import type { McpServerToolsDependencies } from './types.ts';

type PreparedCall = { server: McpServer; tool: McpTool; toolArguments: Record<string, unknown>; preview: string };

/** One reviewed call: find the tool, show exactly what is sent, check again, send. Returns the text for the model. */
export async function callMcpTool(
  dependencies: McpServerToolsDependencies,
  rawArguments: Record<string, unknown>,
  toolContext: ToolContext,
): Promise<string> {
  const { approve } = toolContext;
  if (!approve) throw new ToolInputError(MCP_TOOL_ERROR.needsPanel);

  const call = await prepareCall(dependencies, rawArguments);
  const answer = await approve(callCard(call, await cardWarnings(dependencies, call, toolContext)));
  const { decision, view } = answer;

  if (decision.decision !== 'apply') {
    toolContext.resolved?.(view, 'rejected', decision.reason ?? 'rejected');
    await recordCall({ dependencies, call, toolContext }, 'not sent');
    return MCP_TOOL_TEXT.notSent(decision.note);
  }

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
    // What a tool does and sends is unknown here, and its own "read-only" hint proves nothing.
    alwaysAsk: true,
  };
}

/** An unreadable banned list throws here, so nothing is sent without that check. */
async function cardWarnings(
  { bannedWords }: McpServerToolsDependencies,
  { toolArguments }: PreparedCall,
  { locality }: ToolContext,
): Promise<string[]> {
  const matches = matchedTerms(JSON.stringify(toolArguments), compileBannedTerms(await bannedWords()));
  return [
    ...(locality === 'local' ? [MCP_TOOL_TEXT.privateNotes] : []),
    ...(matches.length > 0 ? [MCP_TOOL_TEXT.bannedWords(matches.join(', '))] : []),
  ];
}

type ReviewedCall = { dependencies: McpServerToolsDependencies; call: PreparedCall; toolContext: ToolContext };

async function sendCall(reviewed: ReviewedCall, { view, decision }: ApprovalResponse): Promise<string> {
  const { dependencies, call, toolContext } = reviewed;
  const { server, tool, toolArguments } = call;
  const signals = [toolContext.signal, decision.signal].filter((signal) => signal !== undefined);

  try {
    await requireUnchanged(dependencies, call);
    const answer = await dependencies.servers.call(server, { tool, toolArguments, signal: AbortSignal.any(signals) });
    const detail = answer.isError ? MCP_TOOL_TEXT.answeredWithError : MCP_TOOL_TEXT.answered;
    toolContext.resolved?.(view, 'applied', detail(server.name));
    await recordCall(reviewed, 'sent');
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

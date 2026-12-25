import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { readRecord, readText } from '../../../../core/src/shared/field-readers.ts';
import { claudeSessionsFolder } from './claude-sessions.ts';
import { permissionAnswer } from './permission-tool.ts';
import type { PermissionQuestion } from './permission-tool.ts';

/**
 * Claude Code's one tool for two things: to go on with a subagent, whose id the Agent tool returns, and to write to
 * the user's other Claude sessions by their names. A note with hidden instructions could ask for the second.
 */
export const AGENT_MESSAGE_TOOL = 'SendMessage';

/** Also keeps the id inside the session's folder: no dots and no slashes. */
const AGENT_ID = /^[\w-]{1,64}$/;
const SUBAGENT = 'agent';
const REFUSAL =
  'Only a subagent that you started in this chat can get a message: use the id that the Agent tool returned.';

type ChatSession = { cwd: string; sessionId: string };

/** Claude Code keeps what each subagent did in a file of the session that started it. No other session has that file. */
async function startedAgent({ cwd, sessionId }: ChatSession, agentId: string): Promise<boolean> {
  try {
    await access(join(await claudeSessionsFolder(cwd), sessionId, 'subagents', `agent-${agentId}.jsonl`));
    return true;
  } catch {
    return false;
  }
}

/** Lets a message through only to a subagent of this chat. Verified with claude 2.1.317 and 2.1.358. */
export async function reviewAgentMessage(session: ChatSession, question: PermissionQuestion): Promise<string> {
  const input = readRecord(question.input);
  const receiver = readText(input.to) ?? '';
  const isAgent = AGENT_ID.test(receiver) && (readText(input.recipient_kind) ?? SUBAGENT) === SUBAGENT;
  return permissionAnswer(input, isAgent && (await startedAgent(session, receiver)) ? null : REFUSAL);
}

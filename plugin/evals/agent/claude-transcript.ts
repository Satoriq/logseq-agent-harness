import { copyFile, mkdir, readdir, readFile, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readRecord, readText } from '../../../core/src/shared/field-readers.ts';
import type { EvalOrchestrator } from './eval-orchestrator.ts';

/** The folder in which the Orchestrator starts Claude Code. */
const CLAUDE_FOLDER = 'claude-cwd';
/** How Claude Code names its folder for the place it runs in. */
const NOT_IN_FOLDER_NAME = /[^a-zA-Z0-9]/gu;
const REAL_MODEL = /^claude-/u;

/** The files that Claude Code wrote about the chats of one Orchestrator of the evals: every call and every result. */
async function sessionFolder(orchestrator: EvalOrchestrator): Promise<string> {
  const place = await realpath(join(orchestrator.folder, CLAUDE_FOLDER));
  const claudeFolder = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude');
  return join(claudeFolder, 'projects', place.replace(NOT_IN_FOLDER_NAME, '-'));
}

function modelsIn(text: string): string[] {
  const names = text
    .split('\n')
    .filter((line) => line.includes('"assistant"'))
    .map((line) => readText(readRecord(readRecord(JSON.parse(line)).message).model) ?? '');
  return [...new Set(names)].filter((name) => REAL_MODEL.test(name));
}

/**
 * Copies the full record of a chat to `target`, for reading later why it went wrong. Returns the full names of the
 * models that answered. A chat with another provider than Claude has no such record.
 */
export async function keepTranscript(orchestrator: EvalOrchestrator, chatId: string, target: URL): Promise<string[]> {
  const folder = await sessionFolder(orchestrator).catch(() => null);
  const sessionId = readText(readRecord((await orchestrator.client.chat(chatId)).chat).claudeSessionId);
  if (folder === null || sessionId === undefined) return [];

  const file = `${sessionId}.jsonl`;
  if (!(await readdir(folder).catch((): string[] => [])).includes(file)) return [];

  await mkdir(new URL('./', target), { recursive: true });
  await copyFile(join(folder, file), fileURLToPath(target));
  return modelsIn(await readFile(join(folder, file), 'utf8'));
}

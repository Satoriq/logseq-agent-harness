import { isRecord } from '../../../../core/src/shared/guards.ts';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { CODEX_DISABLED_FEATURES } from '../../../../core/src/contracts/capability-policy.ts';
import type { ConsultRequest } from '../provider-types.ts';
import { createCodexProcessEnvironment } from './codex-process.ts';

const FAILED = 'Codex could not complete a tool-free memory review.';

export function completionEvent(line: string): string | null {
  const event: unknown = JSON.parse(line);
  if (!isRecord(event) || typeof event.type !== 'string') throw new Error(FAILED);
  if (['thread.started', 'turn.started'].includes(event.type)) return '';
  if (event.type === 'turn.completed') return null;

  const item = event.item;

  if (
    !['item.started', 'item.completed', 'item.updated'].includes(event.type) ||
    !isRecord(item) ||
    typeof item.type !== 'string' ||
    !['reasoning', 'agent_message'].includes(item.type)
  ) {
    throw new Error(FAILED);
  }

  return completedText(event.type, item);
}

function completedText(type: string, item: Record<string, unknown>) {
  return type === 'item.completed' && item.type === 'agent_message' && typeof item.text === 'string' ? item.text : '';
}

function completionArgs(model: string, systemPromptFile: string) {
  return [
    'exec',
    '--json',
    '--ephemeral',
    '--ignore-user-config',
    '--ignore-rules',
    '--skip-git-repo-check',
    '--sandbox',
    'read-only',
    ...[...CODEX_DISABLED_FEATURES, 'memories', 'multi_agent', 'image_generation'].flatMap((name) => [
      '--disable',
      name,
    ]),
    '-c',
    'web_search="disabled"',
    '-c',
    'features.multi_agent_v2=false',
    '-c',
    'approval_policy="never"',
    '-c',
    `model_instructions_file=${JSON.stringify(systemPromptFile)}`,
    ...(model === 'default' ? [] : ['--model', model]),
    '-',
  ];
}

export async function completeCodex(
  bin: string,
  cwd: string,
  { model, question, systemPromptFile, signal }: ConsultRequest & { systemPromptFile: string },
) {
  const args = completionArgs(model, systemPromptFile);
  const child = spawn(bin, args, {
    cwd,
    env: createCodexProcessEnvironment(),
    signal,
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: true,
  });
  const closed = new Promise<boolean>((resolve) => {
    child.on('error', () => resolve(false));
    child.on('close', (code) => resolve(code === 0));
  });
  child.stdin.on('error', () => undefined);
  child.stdin.end(question);
  let answer = '';
  let finished = false;

  try {
    for await (const line of createInterface({ input: child.stdout })) {
      const piece = completionEvent(line);
      if (piece === null) finished = true;
      else if (piece) answer = piece;
    }

    if (!(await closed) || !finished || typeof answer !== 'string' || !answer) throw new Error(FAILED);

    return answer;
  } catch {
    child.kill();
    throw new Error(FAILED);
  }
}

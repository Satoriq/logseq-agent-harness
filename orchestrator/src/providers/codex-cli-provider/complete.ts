import { CompletionLimit, quotaError } from '../usage-limit.ts';
import { isRecord } from '../../../../core/src/shared/guards.ts';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { CODEX_DISABLED_FEATURES } from '../../../../core/src/contracts/capability-policy.ts';
import type { ConsultRequest } from '../provider-types.ts';
import { createCodexProcessEnvironment, OWN_AGENTS_OFF } from './codex-process.ts';

const FAILED = 'Codex could not complete a tool-free request.';

export type CompletionMetrics = {
  onUsage: (usage: unknown) => void;
  onText: () => void;
};

export function completionEvent(line: string, metrics?: CompletionMetrics): string | null {
  const event: unknown = JSON.parse(line);
  if (!isRecord(event) || typeof event.type !== 'string') throw new Error(FAILED);

  if (
    (event.type === 'error' || event.type === 'turn.failed') &&
    (quotaError(event.error) || quotaError(event.message))
  ) {
    throw new CompletionLimit();
  }

  if (['thread.started', 'turn.started'].includes(event.type)) return '';

  if (event.type === 'turn.completed') {
    metrics?.onUsage(event.usage);
    return null;
  }

  return completionItem(event.type, event.item, metrics);
}

function completionItem(eventType: string, item: unknown, metrics?: CompletionMetrics) {
  if (
    !['item.started', 'item.completed', 'item.updated'].includes(eventType) ||
    !isRecord(item) ||
    typeof item.type !== 'string' ||
    !['reasoning', 'agent_message'].includes(item.type)
  ) {
    throw new Error(FAILED);
  }

  if (item.type === 'agent_message' && item.text) metrics?.onText();

  return completedText(eventType, item);
}

function completedText(type: string, item: Record<string, unknown>) {
  return type === 'item.completed' && item.type === 'agent_message' && typeof item.text === 'string' ? item.text : '';
}

function completionArgs({
  model,
  systemPromptFile,
  effort,
  fast,
}: {
  model: string;
  systemPromptFile: string;
  effort: ConsultRequest['effort'];
  fast: boolean;
}) {
  return [
    'exec',
    '--json',
    '--ephemeral',
    '--ignore-user-config',
    '--ignore-rules',
    '--skip-git-repo-check',
    '--sandbox',
    'read-only',
    ...[...CODEX_DISABLED_FEATURES, 'memories', 'image_generation'].flatMap((name) => ['--disable', name]),
    '-c',
    'web_search="disabled"',
    ...OWN_AGENTS_OFF,
    '-c',
    'approval_policy="never"',
    '-c',
    `model_instructions_file=${JSON.stringify(systemPromptFile)}`,
    ...(effort && effort !== 'auto'
      ? ['-c', `model_reasoning_effort=${JSON.stringify(effort === 'off' ? 'none' : effort)}`]
      : []),
    ...(fast ? ['-c', 'service_tier="fast"'] : []),
    ...(model === 'default' ? [] : ['--model', model]),
    '-',
  ];
}

export async function completeCodex(
  { bin, cwd }: { bin: string; cwd: string },
  {
    model,
    question,
    systemPromptFile,
    signal,
    effort,
    fast,
  }: ConsultRequest & { systemPromptFile: string; fast?: boolean },
  metrics?: CompletionMetrics,
) {
  const args = completionArgs({ model, systemPromptFile, effort, fast: fast === true });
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
      const piece = completionEvent(line, metrics);
      if (piece === null) finished = true;
      else if (piece) answer = piece;
    }

    if (!(await closed) || !finished || typeof answer !== 'string' || !answer) throw new Error(FAILED);

    return answer;
  } catch (error) {
    child.kill();
    if (error instanceof CompletionLimit) throw error;

    throw new Error(FAILED, { cause: error });
  }
}

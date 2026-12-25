import { WORK_DEFAULTS } from '../../../core/src/contracts/work-limits.ts';
import { PERCENT } from '../../../core/src/shared/units.ts';
import { LOCAL_MODEL_CONTEXT_CHARS_PER_TOKEN } from '../../../core/src/shared/local-model-context.ts';
import { messageText } from '../chats/chat-store/index.ts';
import type { TurnRequest } from './provider-types.ts';

// The CLI owns the existing session, its tokenizer and automatic compaction.
// Estimate only new input. Never set a larger model window or truncate the user's message.
const STANDARD_WINDOW = 200_000;
const LONG_WINDOW = 1_000_000;
const LONG_CLAUDE = /^(?:Opus 4\.[6-9]|Opus [5-9]|Sonnet 4\.6|Sonnet [5-9]|Haiku 5\.5|Fable)(?:\b|$)/i;

export function claudeWindow(label: string): number {
  return LONG_CLAUDE.test(label) ? LONG_WINDOW : STANDARD_WINDOW;
}

type ModelWindow = {
  provider: { id: string };
  limits: typeof WORK_DEFAULTS;
  contextWindowTokens?: number;
};

function usesCliWindow({ id }: ModelWindow['provider']): boolean {
  return id === 'codex' || id === 'claude';
}

/** The model's context window, or the smaller one set for Claude and Codex. */
export function windowTokens({ provider, limits, contextWindowTokens }: ModelWindow): number {
  const detected = contextWindowTokens ?? STANDARD_WINDOW;
  return usesCliWindow(provider) && limits.cliWindowTokens ? Math.min(detected, limits.cliWindowTokens) : detected;
}

export function toolBudget({ provider, limits, contextWindowTokens }: ModelWindow): number | undefined {
  if (!usesCliWindow(provider)) return undefined;

  const window = windowTokens({ provider, limits, contextWindowTokens });
  return limits.toolPercent
    ? Math.max(1, Math.floor((window * LOCAL_MODEL_CONTEXT_CHARS_PER_TOKEN * limits.toolPercent) / PERCENT))
    : Infinity;
}

export function cliBudget(request: TurnRequest, start = 0) {
  const limits = request.limits ?? WORK_DEFAULTS;
  const detected = request.contextWindowTokens ?? STANDARD_WINDOW;
  const window = limits.cliWindowTokens ? Math.min(detected, limits.cliWindowTokens) : detected;
  const input = request.messages.slice(start).reduce((n, message) => n + messageText(message).length, 0);
  const capacity = window * LOCAL_MODEL_CONTEXT_CHARS_PER_TOKEN;
  const found = [
    request.retrievalContext,
    request.krakenReport,
    request.plan,
    request.skills,
    request.continuing?.progress,
  ].join('').length;
  const available = Math.max(0, capacity - input - found - (request.project?.length ?? 0));
  const attachedChars = Math.floor((available * limits.attachedPercent) / PERCENT);
  const memoryChars = Math.floor((available * limits.memoryPercent) / PERCENT);

  if (!available) {
    request.emit({
      type: 'notice',
      code: 'context.window',
      message: `New input may exceed the estimated ${window.toLocaleString('en-US')} token window. Automatic notes and memory were omitted. If the CLI cannot compact, split the input.`,
    });
  }

  return { attachedChars, memoryChars, cliMemoryWords: limits.cliMemoryWords || undefined };
}

import { readList, readText } from '../../../../core/src/shared/field-readers.ts';
import type { ClaudeEventReader } from './claude-events.ts';
import { contextWindowOf } from './claude-usage.ts';
import type { ClaudeEvent } from './types.ts';

const MISSING_CONVERSATION_ERROR = /no conversation found/i;

/** The session to resume no longer exists, so nothing was sent. */
export function isMissingConversation(failure: string | undefined): boolean {
  return failure !== undefined && MISSING_CONVERSATION_ERROR.test(failure);
}

/** How full the model's context is now. Nothing when claude does not report both numbers. */
export function contextSize(latestCall: ClaudeEventReader['latestCall'], modelUsage: unknown) {
  const contextWindowTokens = contextWindowOf(modelUsage, latestCall?.model);
  return latestCall && contextWindowTokens !== undefined
    ? { contextTokens: latestCall.tokens, contextWindowTokens }
    : {};
}

/** Why claude's result is an error, or null when the turn succeeded. */
export function resultFailure({ is_error: isError, subtype, result, errors }: ClaudeEvent): string | null {
  if (isError !== true && subtype === 'success') return null;

  const reasons = [readText(result), readList(errors).map(String).join('; ')];
  return reasons.find(Boolean) ?? String(subtype);
}

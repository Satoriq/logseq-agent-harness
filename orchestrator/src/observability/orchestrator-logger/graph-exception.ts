import { exceptionName } from '../../../../core/src/observability/error-reasons.ts';
import { GraphError } from '../../../../core/src/graph/graph-query.ts';

const KNOWN_GRAPH_CODE =
  /^(?:exit-\d{1,3}|cli|no-graph|bad-graph|graph-not-open|graph-unavailable|busy|server-unavailable|timeout|bad-id|bad-time|bad-property|bad-day)$/;

export function safeGraphCode(code: unknown) {
  return typeof code === 'string' && KNOWN_GRAPH_CODE.test(code) ? code : 'other';
}

/** A line of a stack trace in this repository's own code. The folders above it name the user, so they stay out. */
const OWN_FRAME = /^\s+at .*?((?:orchestrator|core)\/(?:src|bin)\/[\w/-]+\.ts:\d+:\d+)\)?$/gm;
const KNOWN_FRAME = /^(?:orchestrator|core)\/(?:src|bin)\/[\w/-]+\.ts:\d+:\d+$/;
const MAX_FRAMES = 3;

/** Where the error was thrown, as places in this repository's own files. */
function ownFrames(error: unknown): string[] {
  const stack = error instanceof Error ? (error.stack ?? '') : '';
  return Array.from(stack.matchAll(OWN_FRAME), ([, frame = '']) => frame).slice(0, MAX_FRAMES);
}

export function framesSummary(frames: unknown): string | undefined {
  if (!Array.isArray(frames)) return undefined;

  const known = frames.filter((frame) => typeof frame === 'string' && KNOWN_FRAME.test(frame));
  return known.length > 0 ? `at ${known.join(' < ')}` : undefined;
}

export function safeException(error: unknown) {
  const frames = ownFrames(error);

  // CLI codes and even Error.name can be arbitrary user-controlled text.
  if (error instanceof GraphError) {
    return { exception: 'GraphError', graphCode: safeGraphCode(error.code), frames };
  }

  return { exception: exceptionName(error), frames };
}

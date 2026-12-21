import { GraphError } from '../../../../core/src/graph/graph-query.ts';

const KNOWN_GRAPH_CODE =
  /^(?:exit-\d{1,3}|cli|no-graph|bad-graph|graph-not-open|graph-unavailable|busy|server-unavailable|timeout|bad-id|bad-time|bad-property|bad-day)$/;

export function safeGraphCode(code: unknown) {
  return typeof code === 'string' && KNOWN_GRAPH_CODE.test(code) ? code : 'other';
}

export function safeException(error: unknown) {
  // CLI codes and even Error.name can be arbitrary user-controlled text.
  if (error instanceof GraphError) {
    return { exception: 'GraphError', graphCode: safeGraphCode(error.code) };
  }

  const kind = [TypeError, RangeError, SyntaxError, ReferenceError, Error].find((type) => error instanceof type);
  return { exception: kind?.name ?? 'unknown' };
}

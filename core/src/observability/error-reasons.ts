/**
 * Why something failed, as one of a few fixed words. An error's own text can quote a prompt, a note or a path, so
 * the error log gets this word and never the text.
 */
const REASON_PATTERNS = [
  ['rate-limit', /rate.?limit|too many requests|\b429\b/i],
  ['usage-limit', /quota|usage limit|plan limit|billing|credits?\b/i],
  ['queue-limit', /queue limit/i],
  ['context-too-long', /context[ _-](?:length|window|limit|overflow|budget)|prompt is too long|too many tokens/i],
  ['timeout', /timed? ?out|timeout/i],
  ['overloaded', /overloaded|\b(?:503|529)\b/i],
  ['unreachable', /cannot reach|could not reach|failed to fetch|network error|connection lost|reconnecting/i],
  ['unreachable', /ECONNREFUSED|ECONNRESET|ENOTFOUND|EPIPE|did not answer/i],
  [
    'signed-out',
    /unauthorized|forbidden|not logged in|log in|sign in|signed out|api key|(?:invalid|orchestrator) token|\b40[13]\b/i,
  ],
  ['gpu', /webgpu|\bgpu\b|allocation failed/i],
  ['out-of-memory', /out of memory|memory limit|ENOMEM/i],
  ['disk', /ENOSPC|disk space|no space/i],
  ['no-permission', /EACCES|EPERM|permission denied/i],
  ['program-missing', /ENOENT|not installed|command not found/i],
  ['model-missing', /unknown (?:backup )?model|model\b.*\bnot found/i],
  ['too-large', /too (?:large|long|big)|larger than|\b413\b/i],
  ['bad-answer', /invalid json|unexpected (?:token|end)|malformed/i],
  ['graph', /\bgraph\b/i],
] as const;

export type ErrorReason = (typeof REASON_PATTERNS)[number][0] | 'other';

const REASONS: ReadonlySet<unknown> = new Set(['other', ...REASON_PATTERNS.map(([reason]) => reason)]);

const EXCEPTIONS = [TypeError, RangeError, SyntaxError, ReferenceError, Error];

export function errorReason(text: unknown): ErrorReason {
  if (typeof text !== 'string') return 'other';

  return REASON_PATTERNS.find(([, pattern]) => pattern.test(text))?.[0] ?? 'other';
}

export function readErrorReason(value: unknown): ErrorReason | undefined {
  return REASONS.has(value) ? (value as ErrorReason) : undefined;
}

/** The built-in kind of an error. Its own `name` can be any text. */
export function exceptionName(error: unknown): string {
  return EXCEPTIONS.find((type) => error instanceof type)?.name ?? 'unknown';
}

export function readExceptionName(value: unknown): string | undefined {
  return value === 'unknown' || EXCEPTIONS.some(({ name }) => name === value) ? (value as string) : undefined;
}

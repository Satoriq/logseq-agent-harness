import { framesSummary, safeGraphCode } from './graph-exception.ts';
import { readWarningCode } from '../../../../core/src/contracts/warning-codes.ts';
import { errorLogLine } from '../../../../core/src/contracts/panel-errors.ts';
import { readErrorReason } from '../../../../core/src/observability/error-reasons.ts';
import { appendFileSync, existsSync } from 'node:fs';
import { appendFile, open, stat } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { join as joinPath } from 'node:path';
import { ORCHESTRATOR_VERSION, writeFileAtomic } from '../../configuration/orchestrator-configuration/index.ts';
import type { TurnTrace } from '../../../../core/src/observability/turn-traces.ts';

const MAX_BYTES = 50_000_000;
const HEADER = '# Logseq AI error log\n\nTimes are UTC. Oldest entries are removed at 50 MB.\n\n';
/** Leaves 5% free so a busy orchestrator needn't rewrite 50 MB on every warning. */
const KEPT_SHARE = 0.95;
const LINE_BREAKS = /[\r\n]+/g;
const STEP_ERROR =
  /^(?:provider_error|turn_error|timeout|system_econnrefused|ollama_http_\d{3}|ollama_input_too_long|internal_error|incomplete_stream|cancelled)$/;
const OUTCOME_LABELS: Readonly<Record<string, string>> = { timeout: 'Timeout', error: 'Turn failed' };
const EXCEPTION_NAMES = new Set([
  'GraphError',
  'TypeError',
  'RangeError',
  'SyntaxError',
  'ReferenceError',
  'Error',
  'unknown',
]);
/** What a report shows: enough to see what led to an error, and short enough for a GitHub issue. */
const RECENT_BYTES = 30_000;
const RECENT_LINES = 100;
const PRIVATE_FILE = { mode: 0o600 } as const;
const HEADER_BYTES = Buffer.byteLength(HEADER);

// Only fixed labels and numeric measurements belong here. Never serialize a whole log record or trace.
const providers = new Set([
  'codex',
  'claude',
  'ollama',
  'openai',
  'anthropic',
  'gemini',
  'deepseek',
  'xai',
  'openrouter',
  'mistral',
  'native',
  'plugin',
  'echo',
]);

function providerName(value: unknown): string {
  return typeof value === 'string' && providers.has(value) ? value : 'other';
}

export function failureTimeline(trace: TurnTrace): string | undefined {
  if (
    trace.outcome !== 'error' &&
    trace.outcome !== 'timeout' &&
    !trace.steps.some((step) => step.status === 'error')
  ) {
    return;
  }

  const steps = trace.steps.map((step) => {
    const elapsed = Math.max(0, Math.round(step.startedAt - trace.startedAt));
    const duration = step.durationMs === undefined ? '' : ` (${Math.round(step.durationMs)} ms)`;
    const reason = step.error && STEP_ERROR.test(step.error) ? ` · ${step.error}` : '';
    return `+${elapsed} ms ${step.kind} ${step.status}${duration}${reason}`;
  });
  return `${OUTCOME_LABELS[trace.outcome ?? 'ok'] ?? 'Step failed'} · ${providerName(trace.provider)} · ${Math.round(trace.durationMs ?? 0)} ms · ${steps.join(
    ' → ',
  )}`;
}

type LogFields = Readonly<Record<string, unknown>>;

function join(...parts: readonly unknown[]): string {
  return parts.filter(Boolean).map(String).join(' · ');
}

function graphCodeOf({ graphCode }: LogFields): string | undefined {
  return graphCode ? safeGraphCode(graphCode) : undefined;
}

function contextSummary(message: string, fields: LogFields): string {
  const { code, stage, attempt, exception, frames } = fields;
  return join(
    message,
    code,
    `stage=${String(stage)}`,
    `attempt=${String(attempt)}`,
    exception,
    graphCodeOf(fields),
    framesSummary(frames),
  );
}

/** The event reader supplies only fixed reasons and normalized item categories. */
function codexSummary(message: string, { version, resumed, web, reason }: LogFields): string {
  return join(message, `CLI ${String(version)}`, resumed ? 'resumed' : 'fresh', web ? 'web on' : 'web off', reason);
}

/** The router names the route by its pattern, so an id in the path never gets here. */
function requestSummary(message: string, { route, status, reason, exception, frames }: LogFields): string {
  return join(message, route, `HTTP ${Number(status)}`, readErrorReason(reason), exception, framesSummary(frames));
}

const MESSAGE_SUMMARIES = new Map<string, (message: string, fields: LogFields) => string>([
  ['Chat warning', (message, { code }) => join(message, readWarningCode(code) ?? 'unknown')],
  ['Attached context failed', contextSummary],
  ['Attached context retry', contextSummary],
  ['Codex event rejected', codexSummary],
  ['request failed', requestSummary],
  ['request refused', requestSummary],
]);

export function diagnosticSummary(message: string, fields?: LogFields): string {
  // All logger messages are fixed orchestrator labels. Origin, tool names and request data stay out.
  if (!fields) return message;

  const summarize = MESSAGE_SUMMARIES.get(message);
  if (summarize) return summarize(message, fields);

  const { exception, provider, status, reason, frames } = fields;
  const details = join(
    provider && providerName(provider),
    typeof exception === 'string' && EXCEPTION_NAMES.has(exception) && exception,
    graphCodeOf(fields),
    readErrorReason(reason),
    framesSummary(frames),
  );
  if (details) return join(message, details);

  return typeof status === 'number' ? join(message, `HTTP ${status}`) : message;
}

type LogLevel = 'ERROR' | 'WARN' | 'INFO';

function entryLine(level: LogLevel, summary: string, at = Date.now()): string {
  const origin = `Orchestrator ${ORCHESTRATOR_VERSION}`;
  return `${errorLogLine({ at, level, origin, summary: summary.replace(LINE_BREAKS, ' ') })}\n`;
}

/** Fills `buffer` from `position`; a file that got shorter meanwhile is an error. */
async function readFully(handle: FileHandle, buffer: Buffer, position: number): Promise<void> {
  let offset = 0;

  while (offset < buffer.length) {
    const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, position + offset);
    if (!bytesRead) throw new Error('Error log changed while reading');

    offset += bytesRead;
  }
}

export class ErrorDocument {
  readonly file: string;
  readonly #limit: number;
  #pending = Promise.resolve();

  constructor(directory: string, limit = MAX_BYTES) {
    this.file = joinPath(directory, 'Errors.md');
    this.#limit = limit;
  }

  /** `at` is when it happened, for an error that arrives later. */
  record(level: LogLevel, summary: string, at?: number): void {
    const entry = entryLine(level, summary, at);
    this.#pending = this.#pending
      .then(() => this.#append(entry))
      .catch(() => {
        // Avoid recursive logging on disk errors.
        process.stderr.write('Could not update Errors.md\n');
      });
  }

  /** For a process that is about to end, which no longer waits for a queued write. */
  recordNow(level: LogLevel, summary: string): void {
    try {
      appendFileSync(this.file, (existsSync(this.file) ? '' : HEADER) + entryLine(level, summary), PRIVATE_FILE);
    } catch {
      process.stderr.write('Could not update Errors.md\n');
    }
  }

  flush(): Promise<void> {
    return this.#pending;
  }

  /** The newest entries, oldest first. Empty when nothing was written yet. */
  async recent(): Promise<string> {
    await this.flush();
    const size = await this.#size();
    if (size === 0) return '';

    const text = await this.#tail(size, Math.min(size, RECENT_BYTES));
    const entries = text.split('\n').filter((line) => line.startsWith('- '));
    return entries.slice(-RECENT_LINES).join('\n');
  }

  #size(): Promise<number> {
    return stat(this.file).then(
      ({ size }) => size,
      (error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return 0;

        throw error;
      },
    );
  }

  /** The last `length` bytes of a file of `size`, without the line that the cut went through. */
  async #tail(size: number, length: number): Promise<string> {
    const tail = Buffer.alloc(length);
    const handle = await open(this.file, 'r');

    try {
      await readFully(handle, tail, size - length);
    } finally {
      await handle.close();
    }

    if (length === size) return tail.toString('utf8');

    // Drop the first partial line before decoding UTF-8.
    const split = tail.indexOf('\n');
    return split < 0 ? '' : tail.toString('utf8', split + 1);
  }

  async #append(entry: string): Promise<void> {
    const size = await this.#size();
    const bytes = Buffer.byteLength(entry);
    if (HEADER_BYTES + bytes > this.#limit) throw new Error('Oversized diagnostic');

    if (size + bytes <= this.#limit) {
      await appendFile(this.file, (size ? '' : HEADER) + entry, PRIVATE_FILE);
      return;
    }

    const length = Math.max(0, Math.floor(this.#limit * KEPT_SHARE) - HEADER_BYTES - bytes);
    await writeFileAtomic(this.file, HEADER + (await this.#tail(size, length)) + entry);
  }
}

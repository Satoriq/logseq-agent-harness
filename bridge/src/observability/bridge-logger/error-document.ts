import { safeGraphCode } from './graph-exception.ts';
import { readWarningCode } from '../../../../core/src/contracts/warning-codes.ts';
import { appendFile, open, stat } from 'node:fs/promises';
import { join as joinPath } from 'node:path';
import { BRIDGE_VERSION, writeFileAtomic } from '../../configuration/bridge-configuration/index.ts';
import type { TurnTrace } from '../../../../core/src/observability/turn-traces.ts';

const MAX_BYTES = 50_000_000;
const HEADER = '# Logseq AI error log\n\nTimes are UTC. Oldest entries are removed at 50 MB.\n\n';
/** Leaves 5% free so a busy bridge needn't rewrite 50 MB on every warning. */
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
  const { code, stage, attempt, exception } = fields;
  return join(message, code, `stage=${String(stage)}`, `attempt=${String(attempt)}`, exception, graphCodeOf(fields));
}

/** The event reader supplies only fixed reasons and normalized item categories. */
function codexSummary(message: string, { version, resumed, web, reason }: LogFields): string {
  return join(message, `CLI ${String(version)}`, resumed ? 'resumed' : 'fresh', web ? 'web on' : 'web off', reason);
}

const MESSAGE_SUMMARIES = new Map<string, (message: string, fields: LogFields) => string>([
  ['Chat warning', (message, { code }) => join(message, readWarningCode(code) ?? 'unknown')],
  ['Attached context failed', contextSummary],
  ['Attached context retry', contextSummary],
  ['Codex event rejected', codexSummary],
]);

export function diagnosticSummary(message: string, fields?: LogFields): string {
  // All logger messages are fixed bridge labels. Origin, tool names and request data stay out.
  if (!fields) return message;

  const summarize = MESSAGE_SUMMARIES.get(message);
  if (summarize) return summarize(message, fields);

  const { exception, provider, status } = fields;

  if (typeof exception === 'string' && EXCEPTION_NAMES.has(exception)) {
    return join(message, exception, graphCodeOf(fields));
  }

  if (provider) return join(message, providerName(provider));

  return typeof status === 'number' ? join(message, `HTTP ${status}`) : message;
}

export class ErrorDocument {
  readonly file: string;
  readonly #limit: number;
  #pending = Promise.resolve();

  constructor(directory: string, limit = MAX_BYTES) {
    this.file = joinPath(directory, 'Errors.md');
    this.#limit = limit;
  }

  record(level: 'ERROR' | 'WARN' | 'INFO', summary: string): void {
    const entry = `- ${new Date().toISOString()} · **${level}** · Bridge ${BRIDGE_VERSION} · ${summary.replace(
      LINE_BREAKS,
      ' ',
    )}\n`;
    this.#pending = this.#pending
      .then(() => this.#append(entry))
      .catch(() => {
        // Avoid recursive logging on disk errors.
        process.stderr.write('Could not update Errors.md\n');
      });
  }

  flush(): Promise<void> {
    return this.#pending;
  }

  async #append(entry: string): Promise<void> {
    const size = await stat(this.file).then(
      (s) => s.size,
      (error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return 0;

        throw error;
      },
    );
    const bytes = Buffer.byteLength(entry);
    if (HEADER_BYTES + bytes > this.#limit) throw new Error('Oversized diagnostic');

    if (size + bytes <= this.#limit) {
      await appendFile(this.file, (size ? '' : HEADER) + entry, { mode: 0o600 });
      return;
    }

    // Read the tail only. Drop the first partial line before decoding UTF-8.
    const length = Math.max(0, Math.floor(this.#limit * KEPT_SHARE) - HEADER_BYTES - bytes);
    const tail = Buffer.alloc(length);
    const handle = await open(this.file, 'r');

    try {
      let offset = 0;

      while (offset < length) {
        const { bytesRead } = await handle.read(tail, offset, length - offset, size - length + offset);
        if (!bytesRead) throw new Error('Error log changed while trimming');

        offset += bytesRead;
      }
    } finally {
      await handle.close();
    }

    const split = tail.indexOf('\n');
    const kept = split < 0 ? '' : tail.toString('utf8', split + 1);
    await writeFileAtomic(this.file, HEADER + kept + entry);
  }
}

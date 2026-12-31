import { log } from '../../observability/orchestrator-logger/index.ts';
import { readList, readRecord, readText } from '../../../../core/src/shared/field-readers.ts';
import type { CliResult } from './types.ts';

const TIMED_OUT = /timed?\s*out|ETIMEDOUT/i;
/** The CLI's error codes that may be logged; any other becomes `other`. */
const KNOWN_GRAPH_CODES = new Set([
  'busy',
  'lists-pending',
  'other-graph',
  'server-unavailable',
  'timeout',
  'graph-not-open',
  'graph-unavailable',
  'root-dir-permission',
  'no-graph',
  'bad-graph',
]);
/** These operations print text, so missing JSON is not a failure. */
const TEXT_OPERATIONS = new Set(['graph list', 'diagnostic']);
const DISCOVERY = 'server list';

type WorkerOwner = 'electron' | 'cli' | 'other' | 'invalid';
type WorkerSnapshot = { summary: string; reason?: string };

/** One run of the CLI. The operation comes only from validated command names, never from argv or options. */
export type CliRun = {
  operation: string;
  /** Missing when the program could not be started. */
  result: CliResult | undefined;
  timeoutMs: number;
  attempt: number;
  elapsedMs: number;
};

/** `data.servers` of `logseq server list`, still untrusted, or undefined when the output has another shape. */
export function listedServers(json: unknown): unknown[] | undefined {
  const { servers } = readRecord(readRecord(json).data);
  return Array.isArray(servers) ? readList(servers) : undefined;
}

function workerOwner(row: unknown): WorkerOwner {
  const { graph, 'owner-source': owner } = readRecord(row);
  if (!readText(graph)?.trim()) return 'invalid';

  return owner === 'electron' || owner === 'cli' ? owner : 'other';
}

// Retain only aggregate counts. Never keep graph names or CLI output in the snapshot.
function workerSnapshot(json: unknown): WorkerSnapshot {
  const rows = listedServers(json);
  if (!rows) return { summary: 'workers=unknown', reason: 'invalid-server-list' };

  const count = { electron: 0, cli: 0, other: 0, invalid: 0 };
  for (const row of rows) count[workerOwner(row)] += 1;

  const summary = `workers=${rows.length} electron=${count.electron} cli=${count.cli} other=${count.other} invalid=${count.invalid}`;
  if (count.invalid > 0) return { summary, reason: 'invalid-worker' };

  return rows.length === 0 ? { summary, reason: 'no-workers' } : { summary };
}

export function workerSummary(json: unknown): string {
  return workerSnapshot(json).summary;
}

function hasJson({ json }: Partial<CliResult>): boolean {
  return json !== null && json !== undefined;
}

function outputKind(result: Partial<CliResult>): string {
  const output = result.stdout?.trim() ?? '';
  if (hasJson(result) || output === 'null') return 'parsed';

  return output === '' ? 'empty' : 'invalid';
}

export function measurements(result: Partial<CliResult>, json = true): string {
  const { exitCode = 'unknown', durationMs = 'unknown' } = result;
  return `exitCode=${exitCode} durationMs=${durationMs} json=${json ? outputKind(result) : 'text'}`;
}

function errorCode(result: CliResult | undefined): unknown {
  return readRecord(readRecord(result?.json).error).code;
}

function safeCode(code: unknown): string {
  if (!code) return 'none';

  return typeof code === 'string' && KNOWN_GRAPH_CODES.has(code) ? code : 'other';
}

/** Why a run counts as failed, or undefined when nothing needs logging. */
function failureReason({ operation, result }: CliRun, snapshot: WorkerSnapshot | undefined): string | undefined {
  if (!result) return 'launch-error';
  if (!result.ok) return TIMED_OUT.test(result.stderr) ? 'timeout' : (result.processError ?? 'nonzero-exit');
  if (!TEXT_OPERATIONS.has(operation) && !hasJson(result)) return 'missing-json';

  return errorCode(result) ? 'cli-error' : snapshot?.reason;
}

export class GraphDiagnostics {
  #workers = 'workers=unknown';
  #observedAt: number | null = null;

  record(run: CliRun): void {
    const { operation, result, timeoutMs, attempt, elapsedMs } = run;
    const snapshot = operation === DISCOVERY ? workerSnapshot(result?.json) : undefined;

    if (snapshot) {
      this.#workers = snapshot.summary;
      this.#observedAt = Date.now();
    }

    const reason = failureReason(run, snapshot);
    if (!reason) return;

    const details = result
      ? measurements(result, !TEXT_OPERATIONS.has(operation))
      : `exitCode=unavailable durationMs=${elapsedMs} json=unavailable`;
    const age = this.#observedAt === null ? 'unknown' : Date.now() - this.#observedAt;
    log.warn(
      `Graph CLI · ${operation} · ${reason} · ${details} timeoutMs=${timeoutMs} attempt=${attempt} graphCode=${safeCode(errorCode(result))} ${this.#workers} snapshotAgeMs=${age}`,
    );
  }
}

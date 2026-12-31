import type { LogLevel } from './types.ts';
import { safeException } from './graph-exception.ts';
import { panelErrorSummary } from '../../../../core/src/contracts/panel-errors.ts';
import type { PanelError } from '../../../../core/src/contracts/panel-errors.ts';
import { toMilliseconds } from '../../../../core/src/shared/units.ts';
import { ErrorDocument, diagnosticSummary, failureTimeline } from './error-document.ts';
import type { TurnTrace } from '../../../../core/src/observability/turn-traces.ts';

let documentLog: ErrorDocument | undefined;

export function startErrorDocument(directory: string): ErrorDocument {
  documentLog = new ErrorDocument(directory);
  documentLog.record('INFO', 'Orchestrator started');
  return documentLog;
}

export function recordFailedTurn(trace: TurnTrace): void {
  const summary = failureTimeline(trace);
  if (summary) documentLog?.record('ERROR', summary);
}

/** An older or later time is a wrong clock, and would put the entry where nobody looks. */
const MAX_REPORT_AGE_MS = toMilliseconds({ minutes: 1_440 });

/** Errors the panel reports. They were checked field by field when they were read. */
export function recordPanelErrors(errors: readonly PanelError[]): void {
  const now = Date.now();

  for (const error of errors) {
    const isPlausible = error.at <= now && now - error.at <= MAX_REPORT_AGE_MS;
    documentLog?.record(error.level, panelErrorSummary(error), isPlausible ? error.at : now);
  }
}

/** The newest entries of Errors.md, for a report the user sends. */
export function recentErrors(): Promise<string> {
  return documentLog?.recent() ?? Promise.resolve('');
}

/** For an error that ends the process: written at once, by its kind and place, never its text. */
export function recordCrash(message: string, error: unknown): void {
  documentLog?.recordNow('ERROR', diagnosticSummary(message, safeException(error)));
}

/**
 * Minimal stderr logger. Never pass note content, prompts, model output or tokens here:
 * log what happened (method, path, status, ids, counts), not what was said.
 */

const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

function threshold(): number {
  const env = (process.env.LOGSEQ_AI_LOG_LEVEL ?? 'info') as LogLevel;
  return ORDER[env] ?? ORDER.info;
}

function emit(level: LogLevel, message: string, fields?: Record<string, unknown>): void {
  if (level === 'warn' || level === 'error') {
    documentLog?.record(level === 'warn' ? 'WARN' : 'ERROR', diagnosticSummary(message, fields));
  }

  if (ORDER[level] < threshold()) return;

  const line = fields ? `${message} ${JSON.stringify(fields)}` : message;
  process.stderr.write(`${new Date().toISOString()} ${level.toUpperCase()} ${line}\n`);
}

export const log = {
  debug: (message: string, fields?: Record<string, unknown>) => emit('debug', message, fields),
  info: (message: string, fields?: Record<string, unknown>) => emit('info', message, fields),
  warn: (message: string, fields?: Record<string, unknown>) => emit('warn', message, fields),
  error: (message: string, fields?: Record<string, unknown>) => emit('error', message, fields),
};

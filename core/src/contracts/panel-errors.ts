import type { ErrorReason } from '../observability/error-reasons.ts';
import { readErrorReason, readExceptionName } from '../observability/error-reasons.ts';
import { isRecord } from '../shared/guards.ts';
import { readWarningCode } from './warning-codes.ts';
import type { WarningCode } from './warning-codes.ts';

/** Where in the panel something failed. */
export const PANEL_ERROR_SOURCES = [
  'send',
  'chat',
  'limit-question',
  'queue',
  'attachment',
  'catalog',
  'connection',
  'settings',
  'orchestrator-read',
  'api-watchdog',
  'plan',
  'gpu',
  'index',
  'local-chat',
  'popout',
  'save-chat',
  'memory-review',
  'plugin',
  'uncaught',
] as const;

export type PanelErrorSource = (typeof PANEL_ERROR_SOURCES)[number];

/**
 * An error of the panel for the Orchestrator's Errors.md. Every field is a fixed word, a number or a version: there is
 * no field for an error's own text, which can quote a message or a note.
 */
export type PanelError = {
  at: number;
  level: 'ERROR' | 'WARN';
  source: PanelErrorSource;
  reason: ErrorReason;
  panel: string;
  /** What the plugin's own code calls the failure: a constant in its source, never made from data. */
  label?: string | undefined;
  code?: WarningCode | undefined;
  provider?: string | undefined;
  status?: number | undefined;
  exception?: string | undefined;
  /** Places in the plugin's bundle, such as "index.js:34:56". */
  frames?: readonly string[] | undefined;
};

export const MAX_PANEL_ERRORS = 50;
export const MAX_ERROR_FRAMES = 3;

const VERSION = /^\d{1,5}(?:\.\d{1,5}){1,3}$/;
const LABEL = /^[\w @#:;,.'()/-]{1,120}$/;
const PROVIDER =
  /^(?:claude|codex|ollama|anthropic|openai|gemini|deepseek|xai|openrouter|mistral|native|native-huggingface|plugin|echo)$/;
const FRAME = /^index\.js:\d{1,9}:\d{1,9}$/;
const MIN_HTTP_STATUS = 100;
const MAX_HTTP_STATUS = 599;

function matching(value: unknown, pattern: RegExp): string | undefined {
  return typeof value === 'string' && pattern.test(value) ? value : undefined;
}

function readStatus(value: unknown): number | undefined {
  const isStatus = Number.isInteger(value) && Number(value) >= MIN_HTTP_STATUS && Number(value) <= MAX_HTTP_STATUS;
  return isStatus ? Number(value) : undefined;
}

function readFrames(value: unknown): string[] {
  if (!Array.isArray(value)) return [];

  return value.filter((frame): frame is string => matching(frame, FRAME) !== undefined).slice(0, MAX_ERROR_FRAMES);
}

/** Keeps the fields that hold what they should and drops the rest. Null when it is no panel error at all. */
export function readPanelError(value: unknown): PanelError | null {
  if (!isRecord(value) || typeof value.at !== 'number' || !Number.isFinite(value.at)) return null;

  const source = PANEL_ERROR_SOURCES.find((name) => name === value.source);
  const panel = matching(value.panel, VERSION);
  if (!source || !panel) return null;

  return {
    ...{ at: value.at, source, panel },
    level: value.level === 'WARN' ? 'WARN' : 'ERROR',
    reason: readErrorReason(value.reason) ?? 'other',
    label: matching(value.label, LABEL),
    code: readWarningCode(value.code),
    provider: matching(value.provider, PROVIDER),
    status: readStatus(value.status),
    exception: readExceptionName(value.exception),
    frames: readFrames(value.frames),
  };
}

/** The part of a log line that says what failed. */
export function panelErrorSummary(error: PanelError): string {
  const { panel, source, label, reason, code, provider, status, exception, frames = [] } = error;
  return [
    `Panel ${panel}`,
    source,
    label,
    reason,
    code,
    provider,
    status && `HTTP ${status}`,
    exception,
    frames.length > 0 && `at ${frames.join(' < ')}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** One line of Errors.md. `origin` is the program that wrote it, with its version. */
export function errorLogLine(entry: { at: number; level: string; origin: string; summary: string }): string {
  return `- ${new Date(entry.at).toISOString()} · **${entry.level}** · ${entry.origin} · ${entry.summary}`;
}

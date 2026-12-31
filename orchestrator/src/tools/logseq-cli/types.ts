import type { WorkLimits } from '../../../../core/src/contracts/work-limits.ts';
export type CliValue = string | number | boolean;

export type CliRequest = {
  /** e.g. ['show'], ['search', 'block'], ['list', 'task']. */
  command: readonly string[];
  options?: Record<string, CliValue | undefined>;
  /** Graph name; null = the CLI's current graph. */
  graph: string | null;
  /** The data folder that the graph is in; null is the default one. Left out: the one the Orchestrator follows now. */
  root?: string | null;
  /** Must be true for upsert/remove (set only by the approved-write path). */
  allowWrite?: boolean;
  timeoutMs?: number;
  /** Only for the Orchestrator's own fixed queries: may ask the graph's local server without starting the command. */
  viaServer?: boolean;
};

export type CliResult = {
  ok: boolean;
  exitCode: number;
  processError?: 'ENOENT' | 'EACCES' | 'EPERM' | 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' | 'process-error';
  /** Parsed JSON stdout when it parsed, else null. */
  json: unknown;
  stdout: string;
  stderr: string;
  durationMs: number;
};

export type LogseqCliOptions = {
  limits?: () => Promise<WorkLimits>;
  bin: string;
  writeGraphs: readonly string[];
  timeoutMs: number;
  concurrency: number;
};

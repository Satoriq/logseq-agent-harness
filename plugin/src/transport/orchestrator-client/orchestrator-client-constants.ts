import { MS_PER_SECOND, toMilliseconds } from '../../../../core/src/shared/units.ts';

/** How long an Orchestrator call may take before the panel gives up on it. */
export const ORCHESTRATOR_REQUEST_TIMEOUT_MS = 20_000;

export const COMPACT_TIMEOUT_MS = toMilliseconds({ minutes: 10 });
/** The Orchestrator gives up on a download after 9 minutes. */
export const INSTALL_TIMEOUT_MS = toMilliseconds({ minutes: 10 });

export const EVENT_STREAM = {
  dataPrefix: 'data: ',
  longPollSeconds: 25,
  /** Longer than the poll itself, so the Orchestrator ends it first. */
  longPollTimeoutMs: 35_000,
  firstRetryDelayMs: MS_PER_SECOND,
  maxRetryDelayMs: 10_000,
} as const;

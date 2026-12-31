import type { OrchestratorEvent } from '../../../../core/src/contracts/orchestrator-events.ts';

/** An event that may be streamed to a panel or stored as a durable activity receipt (see the core contract). */
export type { OrchestratorEvent } from '../../../../core/src/contracts/orchestrator-events.ts';

/** A reply that is still being written: the text of its events up to now. */
export type RunningReply = { turnId: string; text: string; preview?: string };

export type SinceResult = {
  events: OrchestratorEvent[];
  /** True when events after `after` were already dropped; the client should reload the transcript. */
  gap: boolean;
};

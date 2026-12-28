import type { BridgeEvent } from '../../../../core/src/contracts/bridge-events.ts';

/** An event that may be streamed to a panel or stored as a durable activity receipt (see the core contract). */
export type { BridgeEvent } from '../../../../core/src/contracts/bridge-events.ts';

/** A reply that is still being written: the text of its events up to now. */
export type RunningReply = { turnId: string; text: string; preview?: string };

export type SinceResult = {
  events: BridgeEvent[];
  /** True when events after `after` were already dropped; the client should reload the transcript. */
  gap: boolean;
};

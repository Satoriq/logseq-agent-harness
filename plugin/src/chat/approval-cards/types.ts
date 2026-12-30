import type { BRIDGE_EVENT, BridgeEventPayloads } from '../../../../core/src/contracts/bridge-events.ts';
import type { BridgeClient } from '../../transport/bridge-client/index';

export type ApprovalResolution = BridgeEventPayloads[typeof BRIDGE_EVENT.approvalResolved];

/** A presentation-only view of an unresolved approval. */
export type PendingApproval = {
  id: string;
  /** An automatic change can still be applying, but does not need a review click. */
  reviewable: boolean;
  kind: 'limit' | 'change' | 'consult' | 'outside' | 'banned';
  state: 'waiting' | 'applying';
};

export type ChangeCardsOptions = {
  doc: Document;
  bridge: () => BridgeClient | null;
  onChange: () => void;
  applyAllHint?: string;
  /** Called after the unresolved-card list changes. */
  onPendingChange?: (cards: readonly PendingApproval[]) => void;
  /** Lets a host remove its finished receipts immediately instead of waiting for its retention timer. */
  dismissFinished?: boolean;
};

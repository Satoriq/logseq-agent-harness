import { BRIDGE_EVENT } from '../../../../../core/src/contracts/bridge-events.ts';
import type { RunningTurn } from '../types.ts';

/** A line in the chat about what Continue does. */
export function notice({ events, turnId }: RunningTurn, message: string): void {
  events.append(BRIDGE_EVENT.notice, { message }, turnId);
}

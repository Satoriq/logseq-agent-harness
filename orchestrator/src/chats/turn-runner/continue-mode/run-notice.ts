import { ORCHESTRATOR_EVENT } from '../../../../../core/src/contracts/orchestrator-events.ts';
import type { RunningTurn } from '../types.ts';

/** A line in the chat about what Continue does. */
export function notice({ events, turnId }: RunningTurn, message: string): void {
  events.append(ORCHESTRATOR_EVENT.notice, { message }, turnId);
}

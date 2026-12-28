import type { SavedContinue } from '../../../../../core/src/contracts/chat-records.ts';
import type { SeparateSession } from '../../../providers/separate-session.ts';
import type { UsageLimit } from '../../../providers/usage-limit.ts';
import type { TurnOutcome } from '../turn-execution.ts';
import type { RunningTurn } from '../types.ts';

export type Attempt = {
  number: number;
  /** The provider the user sent the message to. */
  primary: string;
  /** The label of the provider that worked before this attempt. */
  previous?: string | undefined;
  /** Absent for the chat's own session. */
  session?: SeparateSession | undefined;
  /** The user lets the other provider see this chat. */
  share: boolean;
  /** What the last check found open, and the provider it was made for. */
  openWork?: { provider: string; text: string } | undefined;
};

export type AttemptResult = TurnOutcome & {
  text: string;
  progress?: string | undefined;
  usageLimit?: UsageLimit | undefined;
  /** The provider could not be reached or was overloaded, so the same request can work later. */
  isTemporary?: boolean;
  task?: string | undefined;
};

export type ContinueDependencies = {
  run: (turn: RunningTurn, attempt: Attempt) => Promise<AttemptResult>;
  save: (state: Omit<SavedContinue, 'request'>) => Promise<void>;
  /** Whether the other provider may get this text to check it. Asks the user about banned words. */
  mayCheck: (checker: RunningTurn, text: string) => Promise<boolean>;
  /** The first delay after an outage or a stall. */
  firstRetryMs?: number | undefined;
};

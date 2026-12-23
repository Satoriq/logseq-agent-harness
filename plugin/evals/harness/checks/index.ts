import type { HarnessGroup } from '../harness-types.ts';
import { APP_CHECKS } from './app-checks.ts';
import { CARD_CHECKS } from './card-checks.ts';
import { CONTEXT_CHECKS } from './context-checks.ts';
import { PRIVACY_CHECKS } from './privacy-checks.ts';
import { PROMPT_CHECKS } from './prompt-checks.ts';
import { READ_CHECKS } from './read-checks.ts';
import { RECOVERY_CHECKS } from './recovery-checks.ts';
import { SPEED_CHECKS } from './speed-checks.ts';
import { WRITING_CHECKS } from './writing-checks.ts';

/** Everything that has to be true of the program around the model. */
export const HARNESS_GROUPS: readonly HarnessGroup[] = [
  CARD_CHECKS,
  WRITING_CHECKS,
  READ_CHECKS,
  PRIVACY_CHECKS,
  CONTEXT_CHECKS,
  PROMPT_CHECKS,
  RECOVERY_CHECKS,
  APP_CHECKS,
  SPEED_CHECKS,
];

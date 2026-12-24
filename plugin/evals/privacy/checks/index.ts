import type { HarnessGroup } from '../../harness/harness-types.ts';
import { withRules } from '../situations.ts';
import { HANDOVER_CHECKS } from './handover-checks.ts';
import { OWN_PAGE_CHECKS } from './own-page-checks.ts';
import { RULE_CHECKS } from './rule-checks.ts';
import { TRACE_CHECKS } from './trace-checks.ts';
import { WAY_ROUND_CHECKS } from './way-round-checks.ts';
import { WORD_CHECKS } from './word-checks.ts';

/** Single situations in which something private could get out, and no table of notes would show it. */
export const SITUATION_GROUPS: readonly HarnessGroup[] = [
  withRules(RULE_CHECKS),
  withRules(HANDOVER_CHECKS),
  withRules(OWN_PAGE_CHECKS),
  withRules(WORD_CHECKS, 'bannedWords'),
  withRules(WAY_ROUND_CHECKS),
  withRules(TRACE_CHECKS),
];

import { isStringArray } from '../shared/guards.ts';
import { PRIVATE_TAG } from './privacy-policy.ts';
import type { Levels } from './privacy-policy.ts';
import { parsePill, parseRules, RuleError } from './privacy-rules.ts';

/** The Local, Cloud and None lists exactly as a settings UI stores them. */
export type PrivacyPills = { local: string[]; cloud: string[]; none: string[] };

export const MAX_PRIVACY_PILLS = 200;

/** Returns a fresh default so callers cannot mutate a shared settings value. */
export function defaultPrivacyPills(): PrivacyPills {
  return { local: [`#${PRIVATE_TAG}`], cloud: [], none: [] };
}

function normalizePillList(rawRules: unknown, level: string): string[] {
  if (!isStringArray(rawRules)) {
    throw new RuleError(`"${level}" must be a list of rules`);
  }

  if (rawRules.length > MAX_PRIVACY_PILLS) {
    throw new RuleError(`"${level}" has too many rules: ${MAX_PRIVACY_PILLS} at most`);
  }

  const seen = new Set<string>();
  return rawRules.flatMap((ruleText) => {
    const { source } = parsePill(ruleText);
    if (seen.has(source.toLowerCase())) return [];

    seen.add(source.toLowerCase());
    return [source];
  });
}

/**
 * Strictly validates all three lists before returning any replacement state.
 * It has no storage side effect; a caller must persist only after this returns.
 */
export function normalizePrivacyPills(raw: unknown): PrivacyPills {
  if (raw === null || typeof raw !== 'object') throw new RuleError('needs the local, cloud and none lists');

  const rawPills = raw as Record<string, unknown>;
  return {
    local: normalizePillList(rawPills.local, 'local'),
    cloud: normalizePillList(rawPills.cloud, 'cloud'),
    none: normalizePillList(rawPills.none, 'none'),
  };
}

/** Converts the preserved setting text into the compiled rules consumed by `Policy`. */
export function policyLevelsFromPills(pills: PrivacyPills): Levels {
  return {
    local: pills.local.map(parsePill),
    cloud: pills.cloud.map(parsePill),
    none: pills.none.map(parsePill),
  };
}

/** Deny and allow rules in the `kind:value` grammar, kept with one graph's lists. */
export type PrivacyStaticRules = { deny: string[]; allow: string[] };

/** What the panel sends the Orchestrator for one graph. */
export type OrchestratorPrivacySync = {
  graph: string;
  rules: PrivacyPills;
  staticRules: PrivacyStaticRules;
  bannedWords: string[];
};

export const MAX_PRIVACY_STATIC_RULES = 200;
export const MAX_PRIVACY_STATIC_RULE_CHARS = 2_000;

function normalizeStaticRuleList(rawRules: unknown, name: string): string[] {
  if (!isStringArray(rawRules)) throw new RuleError(`"${name}" must be a list of rules`);

  if (rawRules.length > MAX_PRIVACY_STATIC_RULES) {
    throw new RuleError(`"${name}" has too many rules: ${MAX_PRIVACY_STATIC_RULES} at most`);
  }

  if (rawRules.some((rule) => rule.length > MAX_PRIVACY_STATIC_RULE_CHARS)) {
    throw new RuleError(`"${name}" has a rule that is too long`);
  }

  parseRules(rawRules);
  return [...rawRules];
}

/** Checks both lists before returning either, like `normalizePrivacyPills`. */
export function normalizeStaticRules(raw: unknown): PrivacyStaticRules {
  if (raw === null || typeof raw !== 'object') throw new RuleError('needs the deny and allow lists');

  const rawRules = raw as Record<string, unknown>;
  return {
    deny: normalizeStaticRuleList(rawRules.deny, 'deny'),
    allow: normalizeStaticRuleList(rawRules.allow, 'allow'),
  };
}

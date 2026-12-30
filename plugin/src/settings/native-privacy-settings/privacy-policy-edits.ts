import type { PrivacyLists } from '../../contracts/plugin-contracts.ts';
import type { PluginPrivacySnapshotUpdater } from '../../engine/privacy-store/index.ts';
import type { PluginPrivacySnapshotInput } from '../../engine/privacy-store/types.ts';
import { addPill } from '../plugin-settings-schema/index.ts';
import { LINE_BREAK } from '../../../../core/src/shared/text-patterns.ts';

/** The parts of a privacy policy the settings card edits. Graph, version and timestamps stay the store's. */
type PolicyLists = Pick<PluginPrivacySnapshotInput, 'staticRules' | 'pills' | 'bannedWords'>;

/** The two boxes of a rule: the models that must not see what it matches. */
export type HiddenFrom = { local: boolean; cloud: boolean };
export type HidingRule = { rule: string; hiddenFrom: HiddenFrom };

const REGEX_START = '/';

function policyLists(current: PolicyLists): PolicyLists {
  return { staticRules: current.staticRules, pills: current.pills, bannedWords: current.bannedWords };
}

/** Letter case matters only in a regular expression. */
export function isSameRule(first: string, second: string): boolean {
  if (first.startsWith(REGEX_START) || second.startsWith(REGEX_START)) return first === second;

  return first.toLowerCase() === second.toLowerCase();
}

function withoutRule(rules: readonly string[], rule: string): string[] {
  return rules.filter((candidate) => !isSameRule(candidate, rule));
}

/**
 * The stored lists as rows with two boxes. The `none` list hides from every model and `local` from cloud models
 * only; a rule in both hides from every model.
 */
export function hidingRules({ local, none }: PrivacyLists): HidingRule[] {
  const cloudOnly = local.filter((rule) => !none.some((hidden) => isSameRule(hidden, rule)));
  return [
    ...none.map((rule) => ({ rule, hiddenFrom: { local: true, cloud: true } })),
    ...cloudOnly.map((rule) => ({ rule, hiddenFrom: { local: false, cloud: true } })),
  ].sort((first, second) => first.rule.localeCompare(second.rule));
}

/*
 * Each edit is applied to the latest stored policy inside the store's lock, not to what the card last showed,
 * so two quick edits never undo each other.
 */

/** Hides what the rule matches from cloud models. A rule that already hides from every model stays that strict. */
export function addHidingRule(text: string): PluginPrivacySnapshotUpdater {
  const rule = text.trim();

  return (current) => {
    const { local, none } = current.pills;
    const isListed = [...local, ...none].some((listed) => isSameRule(listed, rule));
    if (rule === '' || isListed) return policyLists(current);

    return { ...policyLists(current), pills: { ...current.pills, local: [...local, rule] } };
  };
}

/** Local models run on this computer, so what they may not see is hidden from cloud models too. */
export function setHiddenFrom(rule: string, hiddenFrom: HiddenFrom): PluginPrivacySnapshotUpdater {
  return (current) => {
    const local = withoutRule(current.pills.local, rule);
    const none = withoutRule(current.pills.none, rule);
    if (hiddenFrom.local) none.push(rule);
    else if (hiddenFrom.cloud) local.push(rule);

    return { ...policyLists(current), pills: { ...current.pills, local, none } };
  };
}

/** With any rule here, cloud models read only what one of them matches. */
export function addSharedRule(text: string): PluginPrivacySnapshotUpdater {
  return (current) => ({
    ...policyLists(current),
    pills: { ...current.pills, cloud: addPill(current.pills.cloud, text) },
  });
}

export function removeSharedRule(rule: string): PluginPrivacySnapshotUpdater {
  return (current) => ({
    ...policyLists(current),
    pills: { ...current.pills, cloud: current.pills.cloud.filter((candidate) => candidate !== rule) },
  });
}

/** Adds a banned word unless the list already has it in any letter case. */
export function addBannedWord(word: string): PluginPrivacySnapshotUpdater {
  return (current) => {
    const key = word.toLocaleLowerCase();
    const isListed = current.bannedWords.some((candidate) => candidate.toLocaleLowerCase() === key);
    return { ...policyLists(current), bannedWords: isListed ? current.bannedWords : [...current.bannedWords, word] };
  };
}

export function removeBannedWord(word: string): PluginPrivacySnapshotUpdater {
  return (current) => ({
    ...policyLists(current),
    bannedWords: current.bannedWords.filter((candidate) => candidate !== word),
  });
}

export function replaceStaticRules(deny: readonly string[], allow: readonly string[]): PluginPrivacySnapshotUpdater {
  return (current) => ({ ...policyLists(current), staticRules: { deny: [...deny], allow: [...allow] } });
}

/** One rule per non-blank line, trimmed. */
export function ruleLines(text: string): string[] {
  return text
    .split(LINE_BREAK)
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

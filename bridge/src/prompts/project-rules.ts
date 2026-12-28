/**
 * The "Projects:" heading and the list right under it. It ends at the first line that is neither blank nor part of
 * the list, so rules that the user edited can't lose what follows, such as Safety.
 */
const PROJECT_RULES = /^Projects:\n(?:\n|(?:- |[ \t])[^\n]*(?:\n|$))*/mu;

/** The rules for a chat that belongs to no project. */
export function withoutProjectRules(rules: string): string {
  return rules.replace(PROJECT_RULES, '').trimEnd();
}

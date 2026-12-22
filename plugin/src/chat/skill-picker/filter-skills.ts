import type { SkillSummary } from '../../../../core/src/contracts/skills.ts';
import { hasEveryWord } from '../../shared/word-search.ts';

/** Skills with every searched word in their name or description, in the order of the page. */
export function filterSkills(skills: readonly SkillSummary[], search: string): SkillSummary[] {
  return skills.filter(({ name, description }) => hasEveryWord(`${name} ${description}`, search));
}

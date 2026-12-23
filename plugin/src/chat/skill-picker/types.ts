import type { NewSkill, SkillSummary } from '../../../../core/src/contracts/skills.ts';

/** Where the user's skills come from: the "AI skills" page of the graph that is open. */
export type SkillsPort = {
  /** In page order; null when the graph has no such page yet. */
  list: () => Promise<SkillSummary[] | null>;
  openPage: () => void;
  /** Writes a skill to that page, on the user's click. Absent where only Logseq can do it. */
  add?: (skill: NewSkill) => Promise<void>;
};

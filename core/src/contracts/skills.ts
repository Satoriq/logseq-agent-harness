/** The Logseq page with the user's skills. Each top-level block is one skill: its name, with the instructions under it. */
export const SKILLS_PAGE = 'AI skills';
/** Skills go with one message each time they are picked, so a few are enough. */
export const MAX_SKILLS_PER_MESSAGE = 3;
/** About 4,000 tokens for all the picked skills together. A longer text is refused, never cut. */
export const MAX_SKILL_CHARACTERS = 16_000;

/** A skill as chats remember it. */
export type SkillRef = { uuid: string; name: string };
/** A skill as the panel lists it. */
export type SkillSummary = SkillRef & { description: string };

/** A skill as the user types it in the panel. Each line of the instructions becomes a block. */
export type NewSkill = { name: string; description: string; instructions: string };
export const NEW_SKILL_LIMIT = { nameChars: 80, descriptionChars: 200, instructionsChars: 12_000 } as const;

const SKILL_ONLY_TEXT = 'Use the skill I picked.';
const SKILLS_ONLY_TEXT = 'Use the skills I picked.';

/** The words of a message that has a skill and nothing typed: a model needs some to answer. */
export function skillOnlyText(skillCount: number): string {
  return skillCount === 1 ? SKILL_ONLY_TEXT : SKILLS_ONLY_TEXT;
}

/** These words ask nothing about the notes, so there is nothing to search for. */
export function isSkillOnlyText(text: string): boolean {
  return text === SKILL_ONLY_TEXT || text === SKILLS_ONLY_TEXT;
}

export function isSkillsPage(title: string): boolean {
  return title.toLowerCase() === SKILLS_PAGE.toLowerCase();
}

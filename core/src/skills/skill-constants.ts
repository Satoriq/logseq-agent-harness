import { MAX_SKILL_CHARACTERS, SKILLS_PAGE } from '../contracts/skills.ts';
import type { Locality } from '../policy/privacy-policy.ts';

const HIDDEN_ADVICE: Record<Locality, string> = {
  cloud: 'Choose a local model, or change the privacy of that skill.',
  local: 'Change the privacy of that skill to use it.',
};

export const SKILL_ERROR = {
  missing: `A skill you picked is not on the page "${SKILLS_PAGE}" any more, so nothing was sent. Pick it again.`,
  hidden: (name: string, locality: Locality) =>
    `Your privacy settings hide the skill "${name}" from ${locality} models, so nothing was sent. ${HIDDEN_ADVICE[locality]}`,
  tooLong: (length: number) =>
    `The skills you picked have ${length.toLocaleString('en-US')} characters. The limit is ${MAX_SKILL_CHARACTERS.toLocaleString('en-US')}, so nothing was sent. Pick fewer skills or make them shorter.`,
  unreadable: 'Could not read the skills you picked, so nothing was sent. Check that this graph is open in Logseq.',
} as const;

/** What the chat says when a skill was sent without some of its blocks. */
export const SKILL_PARTLY_HIDDEN =
  'Your privacy settings hide a part of the skill you picked, so the model got it without that part.';

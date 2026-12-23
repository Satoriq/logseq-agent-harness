import { MAX_SKILLS_PER_MESSAGE, SKILLS_PAGE } from '../../../../core/src/contracts/skills.ts';

export const SKILL_CLASS = {
  /** On a sent message: the skills it used. */
  used: 'lsai-skills-used',
} as const;

export const SKILL_NAME_MAX = 40;

export const SKILL_TEXT = {
  heading: 'Skills',
  search: 'Search skills…',
  loading: 'Reading your skills…',
  createInLogseq: `To add your own skills, open the page “${SKILLS_PAGE}” in Logseq.`,
  title: 'Instructions you use again and again. Ticked ones go with your next message.',
  note: (count: number) => (count === 0 ? '' : `${count} picked`),
  add: 'Add skill…',
  addTitle: `Writes a new skill to the page “${SKILLS_PAGE}”`,
  noMatch: 'No skill matches.',
  edit: 'Edit skills…',
  editTitle: `Opens the page “${SKILLS_PAGE}”`,
  limit: `You can use up to ${MAX_SKILLS_PER_MESSAGE} skills in one message.`,
  listFailed: 'Could not read your skills.',
  picked: (name: string) => `✦ ${name.slice(0, SKILL_NAME_MAX)}  ×`,
  pickedTitle: 'A skill for the next message (click to remove)',
  used: (names: readonly string[]) => `✦ ${names.join(' · ')}`,
} as const;

export const SKILL_DIALOG_CLASS = { form: 'lsai-dialog-form', primaryButton: 'lsai-primary' } as const;
export const SKILL_DIALOG_KEY = 'new-skill';

export const SKILL_FIELD = {
  name: { label: 'Name', placeholder: 'For example: Weekly review' },
  description: { label: 'Description', placeholder: 'One line about what it does' },
  instructions: { label: 'Instructions', placeholder: 'What the model should do, one step per line', rows: 7 },
} as const;

export const SKILL_DIALOG_TEXT = {
  title: 'Add a skill',
  close: 'Close',
  about: `It becomes a block on the page “${SKILLS_PAGE}”, where you can change it later.`,
  add: 'Add',
  addTitle: 'Writes it into your graph',
  adding: 'Adding…',
  incomplete: 'Fill in a name and the instructions.',
  failed: 'Logseq did not add the skill.',
} as const;

/** The Logseq page that lists the user's projects: one line each, with a link to the project's own page. */
export const PROJECTS_PAGE = 'AI Projects';

/** The headings on a project's page. A project works without them too. */
export const PROJECT_HEADING = {
  goals: 'Goals',
  currentState: 'Current state',
  decisions: 'Decisions',
  openQuestions: 'Open questions',
  tasks: 'Tasks',
  notes: 'Notes',
  problems: 'Problems and limitations',
  experiments: 'Experiments and results',
  ideas: 'Related ideas',
  designs: 'Designs',
  meetings: 'Meetings',
  documents: 'Documents',
  /** Links to other pages of the project. They belong to it, the pages inside them don't. */
  pages: 'Pages',
  conversations: 'AI conversations',
  investigations: 'Investigations',
  /** Links to other projects, whose notes belong to this one too. */
  subprojects: 'Sub-projects',
} as const;

/**
 * The user's rules for the AI are values of properties. Only a real property counts, never text. This one is on a
 * field of a project, where the user sees it.
 */
export const AGENT_INSTRUCTION_PROPERTY = 'Agent instruction';
/** This one is on the project's page, for all of the project. Logseq hides it: the panel has an editor for it. */
export const PROJECT_INSTRUCTIONS_PROPERTY = 'Project instructions';

/** What a new project's page starts with, in this order. The user can delete the ones they don't need. */
export const NEW_PROJECT_HEADINGS: readonly (typeof PROJECT_HEADING)[keyof typeof PROJECT_HEADING][] =
  Object.values(PROJECT_HEADING);

/** About 1,500 tokens. A longer page is shortened, with a note where something was left out. */
export const MAX_PROJECT_BRIEF_CHARACTERS = 6_000;
/** About 2,000 tokens, like the user's instructions for every chat. Longer ones are refused, never cut. */
export const MAX_PROJECT_INSTRUCTION_CHARACTERS = 8_000;
/** What the user may write for all of the project. The rest is for its fields, whose default rules have about 2,400. */
export const MAX_WHOLE_PROJECT_CHARACTERS = 5_000;
export const MAX_PROJECT_NAME_CHARACTERS = 80;

/** A project as the panel lists it. Chats keep only the id of its page, so they follow a new name. */
export type ProjectSummary = { uuid: string; name: string };

/** What a message says about its chat's project: this one, none (`null`), or nothing new when it is left out. */
export type ProjectChoice = string | null;

const HEADING_COLON = /\s*:$/u;

export function isProjectsPage(title: string): boolean {
  return title.toLowerCase() === PROJECTS_PAGE.toLowerCase();
}

/** `heading` is the first line of a block without its heading mark. "Goals", "goals" and "Goals:" are the same. */
export function isProjectHeading(heading: string, expected: string): boolean {
  return heading.trim().replace(HEADING_COLON, '').toLowerCase() === expected.toLowerCase();
}

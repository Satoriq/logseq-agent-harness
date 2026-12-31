import { GOALS_PAGE } from '../../../../core/src/contracts/goals.ts';
import { AGENT_INSTRUCTION_PROPERTY, PROJECTS_PAGE } from '../../../../core/src/contracts/projects.ts';
import { SKILLS_PAGE } from '../../../../core/src/contracts/skills.ts';
import { plural } from '../../../../core/src/shared/text-format.ts';

/** The heading of each write's approval card. */
export const WRITE_CARD_TITLE = {
  addTask: 'Add a task',
  startPlan: 'Start a plan',
  updatePlan: (progress: string) => `Update the plan: ${progress}`,
  createPage: 'Create a page',
  hidePage: 'Hide a page from every model',
  keepPageLocal: 'Keep a page away from cloud models',
  deleteBlocks: (count: number) => `Delete ${count} ${plural(count, 'block')}`,
  deletePages: (count: number) => `Delete ${count} ${plural(count, 'page')}`,
  moveBlocks: (count: number) => (count === 1 ? 'Move a block' : `Move ${count} blocks`),
  linkNotes: (count: number) => (count === 1 ? 'Link a note' : `Link ${count} notes`),
  renamePage: 'Rename a page',
  updatePage: 'Change page tags or properties',
  updatePages: (count: number) => `Change tags or properties on ${count} pages`,
  createTag: 'Create a tag',
  updateTag: 'Change a tag schema',
  createProperty: 'Create a property',
  updateProperty: 'Change a property schema',
  updateMemory: 'Update a memory',
  remember: 'Remember',
  forgetMemory: 'Forget a memory',
  saveDecision: 'Save a decision',
  saveState: 'Save the current state',
  saveQuestion: 'Save an open question',
  saveExperiment: 'Save an experiment',
  saveProblem: 'Save a problem',
  saveIdea: 'Save an idea',
  saveResult: 'Save a result',
  saveImage: 'Save an image',
  importMeeting: 'Import a meeting',
  importDocument: 'Import a document',
  startInvestigation: 'Start an investigation',
  updateImport: 'Update an imported file',
  saveChat: (count: number) => `Save ${count} ${plural(count, 'message')} to a page`,
} as const;

export const REMEMBER_TOOL = 'remember';
export const FORGET_TOOL = 'forget';
export const MOVE_TOOL = 'move_blocks';

/** Shown first on a card that changes what the AI follows. */
export const FOLLOWED_NOTE_WARNING = {
  goals: `This changes "${GOALS_PAGE}". The AI reads that page before every task.`,
  skills: `This changes "${SKILLS_PAGE}". The AI follows what is written there when you pick a skill.`,
  projects: `This changes "${PROJECTS_PAGE}". Every page listed there is a project, and the AI follows its instructions.`,
  members: 'This changes what belongs to the project. A connected app limited to it can read the pages linked there.',
  instructions: `This changes the instructions of a project or the "${AGENT_INSTRUCTION_PROPERTY}" of a field. The AI follows these in project chats.`,
} as const;

export const MAX_TAG_EDITS = 20;
export const MAX_PROPERTY_EDITS = 20;
export const MAX_PROPERTY_VALUES = 50;
export const MAX_PROPERTY_NAME_CHARS = 200;
export const MAX_SCHEMA_PROPERTIES = 30;
export const MAX_MOVES = 50;
export const MAX_REMOVED_PAGE_TITLE_CHARS = 200;
export const MAX_MEMORY_LINE_CHARS = 500;
export const MAX_TOPIC_CHARS = 60;
/** Same-named tags read back when one is looked up by name. */
export const MAX_TAG_CANDIDATES = 100;
/** A rejected value is quoted back to the model up to this length. */
export const MAX_ECHOED_VALUE_CHARS = 60;
/** Stays within the integers a JavaScript number holds exactly. */
export const MAX_NUMBER_MAGNITUDE = 1e15;
/** "Title (50)" is the last free name tried for a new page. */
export const MAX_TITLE_SUFFIX = 50;
/** Edits in one card: enough to tag or retag a large set of blocks at once. */
export const MAX_BLOCK_EDITS = 200;
/** Page updates in one card. */
export const MAX_PAGE_UPDATES = 100;
/** Blocks or pages deleted in one card. */
export const MAX_REMOVE = 100;

export const LINE_BREAK_WITH_PADDING = /\s*\n\s*/g;
export const PUBLISHING_PROPERTY = /publish/u;

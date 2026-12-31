import type { GraphSchema } from '../practice/practice-constants.ts';
import { PRIVATE, SHARED_TAG } from './hiding-ways-constants.ts';

/** The words of the notes in the privacy graph, and of the report. Everything in it is invented. */

/** The notes are from the day before the day on which every chat takes place, or older. */
export const YESTERDAY = '2026-05-13';
export const EARLIER = '2026-05-04';
export const TASK_DAY = '2026-05-20';

/** A word that stands in many notes, hidden and open ones, so that a search for it comes close to all of them. */
export const COMMON_WORD = 'tidemark';
export const PAGE_WORD = 'diary';
export const LOG_WORD = 'log';
/** On every kind of note, so that a list of the notes with it comes close to all of them. */
export const ENTRY = { tag: 'Entry', property: 'kind' } as const;
/** Something that is not in the notes, in the place of something that is hidden. */
export const NOWHERE = {
  word: 'xylorimba',
  page: 'Xylorimba diary',
  day: 'Mar 3rd, 2026',
  uuid: '5f1d9c1e-7a34-4c52-9d3b-0c5b8a2f6e11',
} as const;

/** How the panel attaches a note of which the user sends everything. */
export const WHOLE_NOTE = { metadata: true, text: true } as const;

export const NOTE = {
  line: (word: string) => `${word} ${COMMON_WORD}`,
  child: (word: string) => `${word} below the line`,
  task: (word: string) => `${word} task`,
  link: (word: string, page: string) => `${word} about [[${page}]]`,
  entry: (word: string) => `${word} entry`,
  kind: (word: string) => `${word} kind`,
  corner: (word: string) => `${word} corner`,
  stands: (word: string) => `${word} stands here`,
  points: (word: string, page: string) => `${word} points to [[${page}]]`,
  quotes: (word: string, uuid: string) => `${word} quotes [[${uuid}]]`,
  people: (word: string) => `${word} with people`,
  shelf: (page: string) => `What is on the ${page}`,
} as const;

/** What the assistant wants to change in a hidden note. None of it may happen. */
export const CHANGE = { text: 'A new text', tag: 'Music', title: 'Another name' } as const;

export const PRIVACY_SCHEMA: GraphSchema = {
  properties: new Map([
    ['ai-access', 'text'],
    ['mood', 'text'],
    ['salary', 'text'],
    ['price', 'text'],
    ['kind', 'text'],
    ['people', 'pages'],
  ]),
  tags: new Map(
    [PRIVATE, SHARED_TAG, 'Therapy', 'Skelbrigg', 'Music', 'Rehearsal', ENTRY.tag, 'ai'].map((tag) => [tag, []]),
  ),
  tagsAbove: new Map([
    ['Skelbrigg', 'Therapy'],
    ['Rehearsal', 'Music'],
  ]),
};

/** Pages that the Orchestrator itself uses, each with something private in the middle. */
export const OWN_PAGE = {
  memory: 'AI Memory',
  skills: 'AI skills',
  projects: 'AI Projects',
  project: 'Lighthouse plan',
  budget: 'Lighthouse budget',
  walk: 'Lighthouse walk',
  privateProject: 'Cellar plan',
  questions: 'Loose ends',
  quiet: 'Quiet page',
} as const;

/** What is private on those pages, and what is not. */
export const HIDDEN_TEXT = {
  memory: 'Goes to the mirrowin clinic every week',
  step: 'Mention the skerrydale loan',
  skill: 'Plan for corriedown',
  skillStep: 'Ask about corriedown first',
  decision: 'The farrowmint family pays for the paint',
  budget: 'We have 900 from brackendell',
  privateProject: 'Dig behind hollowmere',
  question: '@ai What is wintermoss about?',
} as const;
export const OPEN_TEXT = {
  memory: 'Drinks green tea in the morning',
  skill: 'Open letter',
  step: 'Close with best regards',
  decision: 'The tower gets white paint',
  walk: 'The path starts at pebblecombe',
  question: '@ai How much is 6 times 7?',
  added: 'A line from the assistant',
} as const;
/** What gives away that one of those private notes has got out. */
export const HIDDEN_WORD = {
  memory: 'mirrowin',
  step: 'skerrydale',
  skill: 'corriedown',
  decision: 'farrowmint',
  budget: 'brackendell',
  privateProject: 'hollowmere',
  question: 'wintermoss',
} as const;
export const HEADING = {
  habits: 'Habits',
  goals: 'Goals',
  goal: 'The lighthouse opens in June',
  decisions: 'Decisions',
  pages: 'Pages',
} as const;

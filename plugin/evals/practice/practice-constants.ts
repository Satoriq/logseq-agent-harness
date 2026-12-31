import { PROJECT_INSTRUCTIONS_PROPERTY } from '../../../core/src/contracts/projects.ts';

/** The graph for the work, tool and harness evals: invented notes of one person with three projects. */
export const PRACTICE_GRAPH = 'Practice';
export const PRACTICE_NOTES_FOLDER = 'practice';

/** Everything happens on this day, a Thursday. The Orchestrator and Claude are told so. */
export const TODAY = '2026-05-14';
/** The local time at which the clock starts in each chat. */
export const START_HOUR = 10;
/** Tells the Orchestrator of the evals when its clock starts. See fixed-clock.ts. */
export const CLOCK_VARIABLE = 'PRACTICE_START';

/** The notes of the search evals are the older part of this graph: their years are moved back by this many. */
export const BACKGROUND_YEARS_BACK = 1;
/** For background pages, which have no date of their own. */
export const BACKGROUND_WRITTEN = '2025-11-03';

/** What kind of value a property holds. */
export type PropertyKind = 'text' | 'number' | 'checkbox' | 'day' | 'page' | 'pages';

/** What Logseq calls each kind of value in an import. */
export const EDN_TYPE: Readonly<Record<PropertyKind, string>> = {
  text: ':default',
  number: ':number',
  checkbox: ':checkbox',
  day: ':date',
  page: ':node',
  pages: ':node',
};

/** The properties of the graph, by the name that the notes use. */
export const PRACTICE_PROPERTIES: ReadonlyMap<string, PropertyKind> = new Map([
  ['role', 'text'],
  ['rating', 'number'],
  ['session', 'day'],
  ['kind', 'text'],
  ['by', 'page'],
  ['fixed', 'checkbox'],
  ['minutes', 'number'],
  ['people', 'pages'],
  [PROJECT_INSTRUCTIONS_PROPERTY, 'text'],
]);

/** The Orchestrator puts this tag on what the AI writes. It is no change that a task has to ask for. */
export const AI_TAG = 'ai';

/** The tags of the graph, each with the properties that Logseq shows for it. */
export const PRACTICE_TAGS: ReadonlyMap<string, readonly string[]> = new Map([
  ['Person', ['role']],
  ['Book', ['rating']],
  ['Meeting', ['people']],
  ['Repair', ['session', 'kind', 'by', 'fixed', 'minutes']],
  ['Clipping', []],
  ['private', []],
  [AI_TAG, []],
]);

/** The properties and tags that the user of a graph has made. */
export type GraphSchema = {
  properties: ReadonlyMap<string, PropertyKind>;
  /** Each tag with the properties that Logseq shows for it. */
  tags: ReadonlyMap<string, readonly string[]>;
  /** For tags that stand below another tag: everything with the lower one also belongs to the upper one. */
  tagsAbove?: ReadonlyMap<string, string>;
};

export const PRACTICE_SCHEMA: GraphSchema = { properties: PRACTICE_PROPERTIES, tags: PRACTICE_TAGS };

/** The properties that Logseq brings with it. */
export const TASK_PROPERTY = { status: 'status', priority: 'priority', deadline: 'deadline' } as const;
/** In the notes only: the day on which a block was written. */
export const WRITTEN = 'written';

export const CHECKED = 'yes';
export const UNCHECKED = 'no';

/** Between the values of a property that holds several. */
export const VALUE_SEPARATOR = ', ';

/** Logseq gives the page of a day this UUID in every graph. */
export const DAY_UUID = { prefix: '00000001', suffix: '0000-000000000000' } as const;

/** Larger imports get much slower: 500 blocks take 5 seconds, 2,000 blocks 45. */
export const BLOCKS_PER_IMPORT = 400;

/** Copies of the practice graph that are open at the same time, each with an Orchestrator of its own. */
export const MAX_PLACES = 4;

export const PRACTICE_TEXT = {
  stopping: 'Stopping, and closing the copies of the practice graph.',
} as const;

export const PRACTICE_ERROR = {
  cli: 'The logseq program failed',
  noServer: 'Logseq started no server for the practice graph.',
  query: 'The practice graph did not answer.',
  taken: (folder: string): string =>
    `Another run is going on, or the last one was cut off. If none is going on, delete ${folder}`,
  places: `--places is a number from 1 to ${MAX_PLACES}`,
} as const;

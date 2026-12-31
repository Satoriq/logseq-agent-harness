/** How a model can search the notes, with the tool of the Orchestrator for it. */
export const SEARCH_TOOL = {
  words: 'search_blocks',
  meaning: 'search_knowledge',
  pages: 'search_pages',
} as const;

export type SearchWay = keyof typeof SEARCH_TOOL;

/** Searches of this kind want a page. All the others want a note. */
export const PAGE_KIND = 'page title';

/** The program that reads the results. It decides how long one result may be. */
export const READER = { id: 'claude' } as const;

/** An Orchestrator has thousands of searches between two starts. Here, more at once only makes them slower. */
export const SEARCHES_AT_ONCE = 4;

export const TOOL_TEXT = {
  either: 'one of both',
  notFound: 'NOT FOUND',
  allOfThem: 'all of them',
  oneSearch: 'ONE SEARCH',
  place: 'place',
  chars: 'characters',
  searches: 'searches',
} as const;

/** The Orchestrator would tell at every start that no server of the graph runs yet. */
export const LOG_LEVEL = { variable: 'LOGSEQ_AI_LOG_LEVEL', quiet: 'error' } as const;

export const TOOL_ERROR = {
  busy: (folder: string) => `Another run is going on, or the last one was cut off. If not, delete ${folder}`,
  noNote: (name: string) => `A search wants "${name}", which is neither the key of a note nor the title of a page`,
  noTool: (name: string) => `The Orchestrator has no tool ${name}`,
} as const;

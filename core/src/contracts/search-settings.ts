import { isRecord } from '../shared/guards.ts';
import { readRecord, readText } from '../shared/field-readers.ts';
import {
  DEFAULT_FOUND_PICTURES,
  MAX_FOUND_CHAT_ANSWERS,
  MAX_FOUND_NOTES,
  MOST_NOTES_PER_SEARCH,
  SCORED_CANDIDATES,
} from './found-notes.ts';
import { KRAKEN_ALL_LEVELS, MAX_KRAKEN_LEVELS } from './work-limits.ts';

/** How a chat looks for things. The panel sends these with each message, and the Orchestrator keeps them with the chat. */

/** What the search agent is told about the chat. */
export const AGENT_CONTEXTS = ['chat', 'question'] as const;
/** What the search agent gives to the model that answers. */
export const AGENT_RESULTS = ['report', 'summary'] as const;

export type SearchLimits = {
  /** Rounds of searching. Each later one looks for what the one before left open. */
  passes: number;
  /** Other wordings of the same question, on top of the first. */
  rephrasings: number;
  /** The fewest searches by meaning in one reply. The model may make more. 0: no minimum. */
  searches: number;
  /** The fewest searches by words in one reply. 0: no minimum. */
  wordSearches: number;
  /** Zero means unlimited for each hybrid candidate list. */
  hybridWords: number;
  hybridVectors: number;
  /** Null follows the plugin setting at search time, including later changes. */
  bm25Cutoff: number | null;
  gemmaCutoff: number | null;
  /** Result limit for searches without a hybrid ranking. Kept for saved settings. */
  notes: number;
  pictures: number;
  /** Answers of the AI in past chats, on top of the notes. */
  chatAnswers: number;
  /** Results of one search by words. */
  wordResults: number;
  /** The fewest levels of backlinks and of outgoing links to follow. The model may go on. KRAKEN_ALL_LEVELS has no end. */
  levelsUp: number;
  levelsDown: number;
  /** The fewest for one reply, when web search is on. 0: no minimum. */
  webSearches: number;
  webPages: number;
};

const FILTER_EFFORTS = [
  'auto',
  'off',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
  'ultra',
  'ultracode',
] as const;

export type SearchSettings = SearchLimits & {
  filterResults: boolean;
  filterThreshold: number;
  filterProvider: string;
  filterModel: string;
  filterEffort: (typeof FILTER_EFFORTS)[number];
  rrf: boolean;
  /** Absent when the search agent follows the chat's limits. */
  agentLimits?: SearchLimits | undefined;
  /** A separate agent on the same model searches first, and the chat's model gets only what it returns. */
  agent: boolean;
  agentWeb: boolean;
  agentContext: (typeof AGENT_CONTEXTS)[number];
  /** The agent gets a summary once the chat is longer than this share of its context window. */
  chatSummaryPercent: number;
  agentResult: (typeof AGENT_RESULTS)[number];
  /** The longest report. 0: no limit of the user's own. */
  reportTokens: number;
  summaryTokens: number;
};

type KeysOf<Kind> = {
  [Key in keyof SearchSettings]-?: SearchSettings[Key] extends Kind ? Key : never;
}[keyof SearchSettings];
export type SearchNumberKey = KeysOf<number>;
export type SearchSwitchKey = KeysOf<boolean>;

/** What the tools apply to each search. The rest is about how the model works. */
export type FoundLimits = Pick<SearchSettings, 'notes' | 'pictures' | 'chatAnswers' | 'wordResults'> &
  Partial<HybridSettings & Pick<SearchLimits, 'gemmaCutoff' | 'bm25Cutoff'>>;
export type HybridSettings = Pick<SearchSettings, 'hybridWords' | 'hybridVectors' | 'rrf'>;

/** A chat's search: the mode it was picked from, and the settings it has now. */
export type SearchChoice = { mode: string; settings: SearchSettings };

export const SEARCH_MODE = { normal: 'normal', kraken: 'kraken' } as const;
export const MAX_SEARCH_MODE_ID_CHARS = 64;

const MAX_PASSES = 5;
const MAX_REPHRASINGS = 10;
const MAX_SEARCHES = 50;
const MAX_WORD_RESULTS = 50;
/** The chat has to leave the agent room to read and to write. */
const MAX_SUMMARY_PERCENT = 80;
const MIN_SUMMARY_TOKENS = 100;
const MAX_INPUT_NUMBER = 999_999_999;

export const SEARCH_RANGE: Readonly<Record<SearchNumberKey, { min: number; max: number }>> = {
  passes: { min: 1, max: MAX_PASSES },
  rephrasings: { min: 0, max: MAX_REPHRASINGS },
  searches: { min: 0, max: MAX_SEARCHES },
  wordSearches: { min: 0, max: MAX_SEARCHES },
  filterThreshold: { min: 0, max: MAX_INPUT_NUMBER },
  hybridWords: { min: 0, max: MAX_INPUT_NUMBER },
  hybridVectors: { min: 0, max: MAX_INPUT_NUMBER },
  notes: { min: 1, max: MOST_NOTES_PER_SEARCH },
  pictures: { min: 0, max: SCORED_CANDIDATES },
  chatAnswers: { min: 0, max: MAX_FOUND_CHAT_ANSWERS },
  wordResults: { min: 1, max: MAX_WORD_RESULTS },
  levelsUp: { min: KRAKEN_ALL_LEVELS, max: MAX_KRAKEN_LEVELS },
  levelsDown: { min: KRAKEN_ALL_LEVELS, max: MAX_KRAKEN_LEVELS },
  webSearches: { min: 0, max: MAX_SEARCHES },
  webPages: { min: 0, max: MAX_SEARCHES },
  chatSummaryPercent: { min: 1, max: MAX_SUMMARY_PERCENT },
  reportTokens: { min: 0, max: MAX_INPUT_NUMBER },
  summaryTokens: { min: MIN_SUMMARY_TOKENS, max: MAX_INPUT_NUMBER },
};

/** How every chat searches until the user picks something else. The system prompt describes the same. */
export const NORMAL_SEARCH: Readonly<SearchSettings> = {
  passes: 1,
  rephrasings: 1,
  searches: 0,
  wordSearches: 0,
  filterResults: true,
  filterThreshold: 10,
  filterProvider: 'anthropic',
  filterModel: 'claude-haiku-5-5',
  filterEffort: 'medium',
  rrf: true,
  hybridWords: 0,
  hybridVectors: 0,
  bm25Cutoff: null,
  gemmaCutoff: null,
  notes: MAX_FOUND_NOTES,
  pictures: DEFAULT_FOUND_PICTURES,
  chatAnswers: MAX_FOUND_CHAT_ANSWERS,
  wordResults: MAX_WORD_RESULTS,
  levelsUp: 1,
  levelsDown: 1,
  webSearches: 0,
  webPages: 0,
  agent: false,
  agentWeb: true,
  agentContext: 'chat',
  chatSummaryPercent: 25,
  agentResult: 'report',
  reportTokens: 100_000,
  summaryTokens: 2_000,
};

export function defaultFilter(provider: string) {
  const filterEffort = NORMAL_SEARCH.filterEffort;

  if (provider === 'codex' || provider === 'openai') {
    return { filterProvider: provider, filterModel: 'gpt-6-luna', filterEffort };
  }

  return {
    filterProvider: provider === 'claude' ? provider : NORMAL_SEARCH.filterProvider,
    filterModel: NORMAL_SEARCH.filterModel,
    filterEffort,
  };
}

/** A separate agent goes deep into the linked notes first. Its numbers of searches are the least it is asked to do. */
export const KRAKEN_SEARCH: Readonly<SearchSettings> = {
  ...NORMAL_SEARCH,
  agent: true,
  // The second round searches with the names that the first one found.
  passes: 2,
  // Different wordings find different starting pages.
  rephrasings: 3,
  // The question and each of its other wordings.
  searches: 4,
  levelsUp: 2,
  levelsDown: 2,
  webSearches: 6,
  webPages: 8,
};

export const SEARCH_NUMBER_KEYS = Object.keys(SEARCH_RANGE) as SearchNumberKey[];
export const SEARCH_LIMIT_KEYS = [
  'passes',
  'rephrasings',
  'searches',
  'wordSearches',
  'hybridWords',
  'hybridVectors',
  'bm25Cutoff',
  'gemmaCutoff',
  'notes',
  'pictures',
  'chatAnswers',
  'wordResults',
  'levelsUp',
  'levelsDown',
  'webSearches',
  'webPages',
] as const satisfies readonly (keyof SearchLimits)[];

export function copySearchLimits(settings: SearchLimits): SearchLimits {
  return Object.fromEntries(SEARCH_LIMIT_KEYS.map((key) => [key, settings[key]])) as SearchLimits;
}

export function agentSearchSettings(settings: SearchSettings): SearchSettings {
  return settings.agentLimits ? { ...settings, ...settings.agentLimits } : settings;
}

const SEARCH_SWITCH_KEYS: readonly SearchSwitchKey[] = ['agent', 'agentWeb', 'rrf', 'filterResults'];

/** The number as it may be used, or null when it is no whole number or out of range. */
export function searchNumber(key: SearchNumberKey, value: unknown): number | null {
  const { min, max } = SEARCH_RANGE[key];
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : null;
}

export function isSearchCutoff(value: unknown): value is number {
  return typeof value === 'number' && value >= 0 && value <= 1;
}

function readCutoff(key: 'gemmaCutoff' | 'bm25Cutoff', value: unknown) {
  if (value === undefined || value === null) return null;
  if (isSearchCutoff(value)) return value;

  throw new Error(`Search setting "${key}" must be between 0 and 1.`);
}

function readNumber(key: SearchNumberKey, value: unknown): number {
  if (value === undefined) return NORMAL_SEARCH[key];

  const read = searchNumber(key, value);
  if (read !== null) return read;

  const { min, max } = SEARCH_RANGE[key];
  throw new Error(`Search setting "${key}" must be a whole number between ${min} and ${max}.`);
}

function readSwitch(key: SearchSwitchKey, value: unknown): boolean {
  if (value === undefined) return NORMAL_SEARCH[key];
  if (typeof value !== 'boolean') throw new Error(`Search setting "${key}" must be true or false.`);

  return value;
}

function readOption<Option extends string>(
  key: 'agentContext' | 'agentResult' | 'filterEffort',
  value: unknown,
  options: readonly Option[],
): Option {
  const read = options.find((option) => option === (value ?? NORMAL_SEARCH[key]));
  if (read === undefined) throw new Error(`Search setting "${key}" must be one of ${options.join(', ')}.`);

  return read;
}

function modelKey(key: 'filterProvider' | 'filterModel', value: unknown): string {
  if (value === undefined) return NORMAL_SEARCH[key];
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Invalid search setting "${key}".`);

  return value.trim();
}

/** Checked settings from untrusted JSON. What is missing is as in every chat; what is wrong throws. */
export function readSearchSettings(value: unknown): SearchSettings {
  const input = readRecord(value);
  const numbers = Object.fromEntries(SEARCH_NUMBER_KEYS.map((key) => [key, readNumber(key, input[key])]));
  const switches = Object.fromEntries(SEARCH_SWITCH_KEYS.map((key) => [key, readSwitch(key, input[key])]));
  const settings = {
    ...(numbers as Record<SearchNumberKey, number>),
    bm25Cutoff: readCutoff('bm25Cutoff', input.bm25Cutoff),
    gemmaCutoff: readCutoff('gemmaCutoff', input.gemmaCutoff),
    ...(switches as Record<SearchSwitchKey, boolean>),
    filterProvider: modelKey('filterProvider', input.filterProvider),
    filterModel: modelKey('filterModel', input.filterModel),
    filterEffort: readOption('filterEffort', input.filterEffort, FILTER_EFFORTS),
    agentContext: readOption('agentContext', input.agentContext, AGENT_CONTEXTS),
    agentResult: readOption('agentResult', input.agentResult, AGENT_RESULTS),
  };
  if (input.agentLimits === undefined) return settings;
  if (!isRecord(input.agentLimits)) throw new Error('Agent limits must be an object.');

  const agentLimits = copySearchLimits(settings);

  for (const key of SEARCH_LIMIT_KEYS) {
    const raw = input.agentLimits[key];
    if (raw === undefined) continue;

    if (key === 'bm25Cutoff' || key === 'gemmaCutoff') agentLimits[key] = readCutoff(key, raw);
    else agentLimits[key] = readNumber(key, raw);
  }

  return { ...settings, agentLimits };
}

export function readSearchChoice(value: unknown): SearchChoice {
  const { mode, settings } = readRecord(value);
  const id = readText(mode);

  if (!id || id.length > MAX_SEARCH_MODE_ID_CHARS) {
    throw new Error(`A search mode needs an id of at most ${MAX_SEARCH_MODE_ID_CHARS} characters.`);
  }

  const parsed = readSearchSettings(settings);
  // Older saved tabs could say Normal while carrying a separate agent from a previous search.
  if (id === SEARCH_MODE.normal) parsed.agent = false;

  return { mode: id, settings: parsed };
}

/** How a message searches. One from a job, @ai or an older panel names no settings. */
export function searchSettingsOf(options: { search?: SearchChoice } | undefined): SearchSettings {
  return options?.search?.settings ?? NORMAL_SEARCH;
}

import type {
  SearchNumberKey,
  SearchSettings,
  SearchSwitchKey,
} from '../../../../core/src/contracts/search-settings.ts';

export const SEARCH_SETTINGS_KEY = 'search-settings';
/** "999 999 999", with its spaces. */
export const MAX_NUMBER_CHARACTERS = 11;

export const SEARCH_SETTINGS_CLASS = {
  agentLimits: 'lsai-agent-limits',
  defaultMode: 'lsai-check lsai-default-mode',
  number: 'lsai-input lsai-field-number',
} as const;

type FieldText = { label: string; hint: string };
type NumberFieldKey = Exclude<SearchNumberKey, 'levelsUp' | 'levelsDown' | 'notes'>;

export const CUTOFF_FIELDS = {
  bm25Cutoff: {
    label: 'BM25F cutoff',
    hint: 'Fraction of the best word score in fused searches (0–1). Clear to use plugin settings.',
  },
  gemmaCutoff: {
    label: 'Gemma cutoff',
    hint: 'Minimum similarity for note matches (0–1). Clear to use plugin settings.',
  },
};

export const SEARCH_NUMBER_TEXT: Readonly<Record<NumberFieldKey, FieldText>> = {
  filterThreshold: {
    label: 'Filter at',
    hint: 'Run only when one combined search returns at least this many visible sources. Zero filters every nonempty search.',
  },
  passes: {
    label: 'Passes',
    hint: 'Rounds of searching. After each one, the model looks for what is still missing.',
  },
  rephrasings: {
    label: 'Rephrasings',
    hint: 'How many other wordings of the question to try after the first.',
  },
  searches: { label: 'Searches by meaning', hint: 'Minimum per reply. The model may do more.' },
  hybridWords: {
    label: 'Word results (BM25F)',
    hint: 'Maximum BM25F candidates. Leave blank or enter 0 for no limit.',
  },
  hybridVectors: {
    label: 'Gemma results',
    hint: 'Maximum Gemma candidates above the similarity threshold. Leave blank or enter 0 for no limit.',
  },
  pictures: { label: 'Pictures per search', hint: 'On top of the notes. 0 for none.' },
  chatAnswers: {
    label: 'Past AI answers per search',
    hint: 'Maximum extra answers after the notes (0–10, default 10). Only relevant answers qualify. Set 0 to skip them.',
  },
  wordSearches: { label: 'Searches by words', hint: 'Minimum per reply. The model may do more.' },
  wordResults: { label: 'Results per word search', hint: 'Limit for the separate search_blocks tool.' },
  webSearches: { label: 'Web searches', hint: 'Minimum per reply. The model may do more.' },
  webPages: { label: 'Web pages to open', hint: 'Minimum per reply. The model may do more.' },
  chatSummaryPercent: {
    label: 'Summarize the chat above (%)',
    hint: 'When the chat takes more than this share of the agent’s context window, the agent gets a summary instead.',
  },
  reportTokens: {
    label: 'Longest report (tokens)',
    hint: 'A longer one is shortened before the chat gets it.',
  },
  summaryTokens: { label: 'Longest summary (tokens)', hint: 'A longer one is shortened before the chat gets it.' },
};

export const SEARCH_LEVEL_TEXT: Readonly<Record<'levelsUp' | 'levelsDown', FieldText>> = {
  levelsUp: {
    label: 'Links up (backlinks)',
    hint: 'Minimum. 1 is what links to a found page, 2 is also what links to those. 0 leaves it to the model.',
  },
  levelsDown: {
    label: 'Links down (links on the page)',
    hint: 'Minimum. 1 is what a found page links to, 2 is also the links on those pages. 0 leaves it to the model.',
  },
};

export const FILTER_TEXT = {
  title: 'Filter agent',
  model: 'Filter model',
  modelHint: 'Choose a configured model. If filtering fails, the chat gets the original results.',
  effort: 'Filter effort',
  effortHint: 'How much reasoning the filter uses.',
  unavailable: 'Unavailable',
  modelLabels: new Map([
    ['claude-haiku-5-5', 'Claude Haiku 5.5'],
    ['gpt-6-luna', 'GPT-6 Luna'],
    ['claude-sonnet-5-6', 'Claude Sonnet 5.6'],
  ]),
};

export const SEARCH_SWITCH_TEXT: Readonly<Record<SearchSwitchKey, FieldText>> = {
  filterResults: {
    label: 'Filter search results',
    hint: 'Filter sends the question, recent chat and matches to the selected Orchestrator model. Large searches may use several paid calls. Local chats require a local filter.',
  },
  agent: {
    label: 'Separate search agent',
    hint: 'Kraken searches before each reply. Enabling it switches Normal to Kraken. The main chat agent receives only the search agent’s report or summary. This uses many more tokens.',
  },
  rrf: {
    label: 'Reciprocal Rank Fusion',
    hint: 'On ranks both lists together and returns all matches that pass the relevance filter. Off combines both lists, words first.',
  },
  agentWeb: { label: 'Agent searches the web', hint: 'After the notes, when web search is on. For Claude and Codex.' },
};

export const AGENT_CONTEXT_TEXT = {
  label: 'What the agent gets',
  hint: 'With only the question, it can’t tell what “that” or “the second one” means.',
  options: { chat: 'The whole chat', question: 'Only my question' } satisfies Record<
    SearchSettings['agentContext'],
    string
  >,
};

export const AGENT_RESULT_TEXT = {
  label: 'What the agent returns',
  hint: 'A report has the relevant notes with their sources. A summary is only the short answer.',
  options: { report: 'Relevant results', summary: 'Only a summary' } satisfies Record<
    SearchSettings['agentResult'],
    string
  >,
};

export const SEARCH_SETTINGS_TEXT = {
  title: 'Search',
  close: 'Close',
  mode: 'Mode',
  modeHint: 'Switching modes keeps web access unchanged.',
  addMode: '+ Add new mode',
  addModeDetail: 'Starts with the settings of this chat',
  modesFull: (most: number) => `You have ${most} modes. Delete one to add another.`,
  defaultDetail: 'Default for new chats',
  ownSettings: 'This chat’s own settings',
  name: 'Name of the mode',
  notes: 'Notes',
  links: 'Links between notes',
  separateLimits: 'Specify separate limits for agent',
  inheritLimits: 'Start with a copy of the main chat’s search limits.',
  customLimits: 'Turn off to discard these limits and follow the main chat again.',
  agentLimits: 'Agent search limits',
  web: 'Web',
  agent: 'Search agent',
  guidance:
    'The model is asked to follow the passes, rephrasings and minimums. How much one search brings is enforced.',
  linkGuidance: 'The least the model is asked to follow. It may go further, and no page is refused.',
  webSearch: 'Web search',
  webGuidance: 'Allow this chat to search the web. The model is asked to do at least the numbers below.',
  noLimit: 'No limit',
  pluginDefault: 'Plugin default',
  wrongCutoff: (label: string) => `Enter a number from 0 to 1 for ${label}, or clear it to use plugin settings.`,
  noMinimum: 'No minimum',
  scope: 'Changes apply to this chat starting with your next message.',
  changed: (mode: string) => `This chat differs from “${mode}”.`,
  noMode: 'These settings belong to this chat only.',
  wrongNumber: (label: string, min: string, max: string) =>
    `${label}: enter a whole number from ${min} to ${max}. The previous number is back.`,
  reset: 'Reset',
  resetTitle: (mode: string) => `Use the settings of “${mode}” again`,
  save: (mode: string) => `Save to “${mode}”`,
  saveTitle: 'Chats that already have this mode keep their settings',
  saveAsNew: 'Save as new mode',
  saveAnswerLimit: 'Save answer limit as default',
  saveAnswerLimitTitle: 'Use this past AI answer limit for Normal and Kraken in new chats.',
  delete: 'Delete mode',
  deleteTitle: 'Chats that have this mode keep their settings',
  default: 'Use as default for all chats',
  defaultTitle: 'New chats start with this mode. Existing chats keep their saved settings.',
} as const;

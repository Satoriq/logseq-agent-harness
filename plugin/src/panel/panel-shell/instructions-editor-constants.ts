export const INSTRUCTIONS_CLASS = {
  root: 'lsai-instr',
  head: 'lsai-instr-head',
  back: 'lsai-btn2 lsai-instr-back',
  help: 'lsai-instr-help',
  text: 'lsai-input lsai-instr-text',
  count: 'lsai-instr-count',
  rules: 'lsai-instr-builtin',
  rulesText: 'lsai-input lsai-instr-text lsai-rules-text',
  resetRules: 'lsai-btn2 lsai-rules-reset',
  saveRules: 'lsai-primary lsai-rules-save',
  actions: 'lsai-actions',
  close: 'lsai-btn2',
  save: 'lsai-primary',
  overLimit: 'lsai-bad',
} as const;

/** How every "unsaved changes" status starts; typing again clears a status that starts with it. */
export const NOT_SAVED_PREFIX = 'Not saved.';

export const INSTRUCTIONS_TEXT = {
  title: 'Global prompt',
  scope: 'kept on this computer · every chat',
  back: 'Back to chat',
  backTitle: 'Close Global prompt (Esc)',
  help:
    'Tell the AI how to work for you: language, tone and length of answers, what you do, how your notes are organized. ' +
    'Used from your next message, in every chat. Privacy rules and approvals always stay on.',
  placeholder:
    'For example:\n- Answer in Ukrainian, short and to the point.\n- I am a product manager; projects are pages tagged #project.\n' +
    '- Put summaries at the top of a page, as bullet points.\n- Ask before rewriting more than a few blocks.',
  count: (length: number, max: number) => `${length} / ${max}`,
  close: 'Close',
  closeTitle: 'Close (Esc)',
  save: 'Save',
  saveTitle: (save: string, saveWithEnter: string) => `Save (${save} or ${saveWithEnter})`,
  memory: (page: string) =>
    `Memory: Claude keeps what it learns about you on the page "${page}" (you approve each change). `,
  openMemory: 'Open it',
  openMemoryTitle: (page: string) => `Open "${page}" in Logseq`,
} as const;

export const RULES_TEXT = {
  /** The Orchestrator has several prompts; a browser-local model has one, without a name. */
  title: ({ name, isEdited = false }: { name?: string | undefined; isEdited?: boolean } = {}) =>
    `System prompt${name ? ` “${name}”` : ''}: replaces Claude's and Codex's own${isEdited ? ' (edited)' : ''}`,
  help:
    "Claude's and Codex's own system prompts are written for coding. This one is sent instead, so the AI works as your personal assistant. " +
    'API and Ollama models get it too. Choose another one at the top of the plugin settings; each keeps its own changes. Privacy filtering, approvals and marking notes as data are in the code, so they stay on whatever this says. ' +
    'The Safety lines are a second layer against notes that try to give the AI orders, so think twice before removing them.',
  reset: 'Back to the default',
  resetTitle: 'Use the system prompt that came with this version',
  save: 'Save system prompt',
  saveTitle: (save: string) => `Save (${save})`,
} as const;

export const INSTRUCTIONS_STATUS_TEXT = {
  none: '',
  loading: 'Loading…',
  saving: 'Saving…',
  saved: 'Saved. Used from your next message.',
  rulesReset: 'Back to the default. Used from your next message.',
  cleared: 'Cleared. The AI uses only the system prompt.',
  discardWarning: `${NOT_SAVED_PREFIX} Close again to discard.`,
  saveFailed: (message: string) => `Not saved: ${message}`,
  loadFailed: (message: string) => `Could not load: ${message}`,
  lastSaved: (time: string) => `Last saved ${time}`,
  orchestratorMissing: 'Connect the orchestrator first (see the setup notes).',
  orchestratorOutdated:
    'This orchestrator is too old for instructions: update it (orchestrator 0.7.0 or newer) and restart it.',
} as const;

import { SETTINGS_CLASS } from '../settings-section/settings-section-constants.ts';

export const PRIVACY_CARD_CLASS = {
  card: SETTINGS_CLASS.card,
  hint: SETTINGS_CLASS.hint,
  warning: SETTINGS_CLASS.warning,
  title: SETTINGS_CLASS.title,
  input: SETTINGS_CLASS.input,
  checkbox: SETTINGS_CLASS.checkbox,
  button: SETTINGS_CLASS.button,
  error: SETTINGS_CLASS.error,
  rules: 'lsai-privacy-rules',
  rule: 'lsai-privacy-rule',
  ruleName: 'lsai-privacy-rule-name',
  ruleOff: 'is-off',
  ruleBox: 'lsai-privacy-rule-box',
  ruleWarning: `${SETTINGS_CLASS.warning} lsai-privacy-rule-warning`,
  pills: 'lsai-pills',
  pill: 'lsai-pill',
  pillRemove: 'lsai-pill-x',
  pillInput: 'lsai-pill-input',
  section: 'lsai-privacy-section',
} as const;

export const PRIVACY_CARD_LIMIT = { ruleRows: 3, pillIconPx: 12 } as const;

export const PRIVACY_CARD_TEXT = {
  storedFor: (graph: string) =>
    `Saved for the graph ${graph} in this plugin's storage on this computer, not in your notes. Models never see these rules or banned words.`,
  rulesTitle: 'Hide these notes from',
  localModels: 'Local models',
  cloudModels: 'Cloud models (API, CLI)',
  hideFromLocal: (rule: string) => `Hide ${rule} from local models`,
  hideFromCloud: (rule: string) => `Hide ${rule} from cloud models`,
  hidesNothing: 'Hides nothing now, so it is not saved. Tick a box, or remove it.',
  rulePlaceholder: 'Add a rule, then Enter: #tag, page name, property:: value or /regex/',
  ruleLabel: 'Add a privacy rule',
  ruleKinds:
    'Local models run on this computer: in Logseq or in Ollama. A new rule hides from cloud models; ' +
    'tick Local models to hide from every model. For a single note, the property ai-access with the value local-only does the same. A local model can set #private or ai-access on a page for you.',
  removePill: (text: string) => `Remove ${text}`,
  privateIsOpen: 'Notes tagged #private are not hidden: cloud models can read them. Add #private to hide them.',
  sharedTitle: 'Share only some notes with cloud models',
  sharedHint:
    'Empty: cloud models read everything the list above does not hide. With a rule here, they read only what it matches, and everything else stays with local models.',
  sharedPlaceholder: '#tag, page name, property:: value or /regex/, then Enter',
  sharedLabel: 'Add a rule for notes cloud models may read',
  bannedTitle: 'Banned words',
  bannedHint:
    'Looked for in the notes, memories and attached files a model is about to get. Each match shows a card where you choose what to send. ' +
    'Attached files: the name and the text of PDF, .txt and .md files. ' +
    'WARNING: words inside pictures cannot be found. The same goes for PDF pages without text you can select, such as scans: ' +
    'a card tells you which pages were not checked, and the file stays back unless you accept it. ' +
    'What you type yourself is not checked.',
  bannedPlaceholder: 'word, phrase or /regex/, then Enter',
  bannedLabel: 'Add a banned word, phrase or regular expression',
  staticTitle: 'Older rules',
  staticHint:
    'This graph still has deny and allow rules from an earlier version. They count for every model: a deny rule hides what it matches, and with any allow rule everything it does not match is hidden too. The list above does the same, so you can move them there and empty both fields.',
  denyPlaceholder: 'One deny rule per line',
  denyLabel: 'Older deny rules',
  allowPlaceholder: 'One allow rule per line',
  allowLabel: 'Older allow rules',
  saveStatic: 'Save older rules',
  graphChanged: 'The active graph changed. Reopen Settings before changing its privacy policy.',
  saveFailed: 'Could not save the DB privacy policy.',
  loadFailed: 'Could not load the DB privacy policy.',
} as const;

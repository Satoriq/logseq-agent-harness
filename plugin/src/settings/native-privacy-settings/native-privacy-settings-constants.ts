export const PRIVACY_CARD_CLASS = {
  card: 'desc-item lsai-privacy',
  hint: 'lsai-privacy-hint',
  warning: 'lsai-privacy-warn',
  title: 'lsai-privacy-label',
  level: 'form-select lsai-privacy-level',
  pills: 'lsai-pills',
  advancedPills: 'lsai-pills lsai-advanced-pills',
  pill: 'lsai-pill',
  pillRemove: 'lsai-pill-x',
  pillInput: 'lsai-pill-input',
  section: 'lsai-writes',
  bannedSection: 'lsai-writes lsai-banned',
  rules: 'form-control',
  button: 'lsai-write-btn',
  error: 'lsai-privacy-error',
} as const;

export const PRIVACY_CARD_LIMIT = { ruleRows: 3, pillIconPx: 12 } as const;

export const PRIVACY_CARD_TEXT = {
  storedFor: (graph: string) =>
    `Saved for the graph ${graph} in this plugin's storage on this computer, not in your notes. Models never see these rules or banned words.`,
  levelLabel: 'Privacy level',
  levelOption: (label: string, count: number) => `${label} · ${count}`,
  rulePlaceholder: '#tag, page, property:: value or /regex/, then Enter',
  ruleLabel: 'Add a privacy rule',
  removePill: (text: string) => `Remove ${text}`,
  privateIsOpen: '#private is off, so notes with that tag are available to local models.',
  privateIsLocal: '#private stays local by default.',
  bannedTitle: 'Banned words',
  bannedHint:
    'Checked in note results, memory and attached files before a model gets them; you review each match in chat. ' +
    'Attached files: the name, and the text of PDF, text, Markdown, CSV, JSON and code files. This is a help, not a guarantee: ' +
    'pictures, scanned pages and text inside pictures cannot be checked. What you type yourself is not checked.',
  bannedPlaceholder: 'word, phrase or /regex/, then Enter',
  bannedLabel: 'Add a banned word, phrase or regular expression',
  staticTitle: 'Static rules',
  staticHint:
    'One rule per line. Deny rules always hide matching notes. With any allow rule here, every note that no allow rule matches is hidden too.',
  denyPlaceholder: 'One deny rule per line',
  denyLabel: 'Static deny rules',
  allowPlaceholder: 'One allow rule per line',
  allowLabel: 'Static allow rules',
  saveStatic: 'Save static rules',
  graphChanged: 'The active graph changed. Reopen Settings before changing its privacy policy.',
  saveFailed: 'Could not save the DB privacy policy.',
  loadFailed: 'Could not load the DB privacy policy.',
} as const;

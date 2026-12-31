export const POPUP_MENU_CLASS = {
  root: 'lsai-pop',
  group: 'lsai-pop-group',
  item: 'lsai-pop-item',
  label: 'lsai-pop-label',
  switch: 'lsai-switch',
  switchOn: 'lsai-on',
  check: 'lsai-pop-check',
  fullLabel: 'lsai-pick-full',
  shortLabel: 'lsai-pick-short',
  anchorOpen: 'lsai-open',
  /** A section with a content of its own, such as the skills. */
  section: 'lsai-menu-section',
  textBox: 'lsai-menu-text-box',
  list: 'lsai-menu-list',
  /** The rows under a list that do something other than pick from it. */
  actions: 'lsai-menu-actions',
  /** Rows that belong together, with a line between such groups. */
  rows: 'lsai-menu-rows',
  /** The keyboard moves through the menu, so the row it is on is shown. */
  keyboard: 'lsai-menu-keys',
  hint: 'lsai-menu-hint',
  /** A part that opens and closes. */
  fold: 'lsai-menu-fold',
  foldHead: 'lsai-pop-item',
  foldNote: 'lsai-menu-fold-note',
  foldArrow: 'lsai-menu-fold-arrow',
  /** Two lines in one row: a name, and a line about it. */
  rowWords: 'lsai-menu-row-words',
  rowName: 'lsai-menu-row-name',
  rowDetail: 'lsai-menu-row-detail',
  /** A row with a "?" beside it. */
  helpRow: 'lsai-menu-help-row',
  edit: 'lsai-menu-edit',
  help: 'lsai-menu-help',
} as const;

export const POPUP_MENU_ATTRIBUTE = {
  item: 'data-lsai-menu-item',
} as const;

export const POPUP_MENU_SELECTOR = {
  enabledItem: `[${POPUP_MENU_ATTRIBUTE.item}]:not(:disabled)`,
} as const;

export const POPUP_MENU_ROLE = {
  menu: 'menu',
  item: 'menuitem',
  checkbox: 'menuitemcheckbox',
} as const;

export const POPUP_MENU_KEY = {
  forward: 'ArrowDown',
  backward: 'ArrowUp',
  close: 'Escape',
  leave: 'Tab',
} as const;

export const POPUP_MENU_LAYOUT = { outsideListenerDelayMs: 0 } as const;

export const ULTRACODE_HELP_URL = 'https://github.com/Satoriq/logseq-agent-harness#ultracode-experimental';

export const POPUP_MENU_TEXT = {
  effort: 'Effort',
  ultracodeDetail: 'Experimental integration',
  ultracodeTitle: 'Extra high, and Claude starts several agents for larger tasks. Uses much more of your plan.',
  ultracodeHelp: 'What is not certain about Ultracode, in the README',
  help: '?',
  check: '✓',
  installLocal: 'Install your first local model in Settings…',
  installLocalTitle: 'Opens plugin settings → Chat models on this computer',
  browserLocalSource: 'Browser-local · Hugging Face',
  ollamaSource: 'Orchestrator · Ollama',
  cliSource: (provider: string) => `Orchestrator CLI · ${provider}`,
  orchestratorSource: (provider: string) => `Orchestrator · ${provider}`,
} as const;

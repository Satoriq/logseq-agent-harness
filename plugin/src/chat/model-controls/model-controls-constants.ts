import type { AutoApprove } from '../../contracts/plugin-contracts';

export const MODEL_CONTROLS_CLASS = {
  model: 'lsai-pill lsai-model',
  effort: 'lsai-pill lsai-effort',
  engine: 'lsai-pill lsai-engine',
  settings: 'lsai-icon lsai-open-settings',
  web: 'lsai-round lsai-web',
  kraken: 'lsai-round lsai-kraken',
  plan: 'lsai-round lsai-plan',
  fast: 'lsai-round lsai-fast',
  on: 'lsai-on',
  unavailable: 'lsai-unavailable',
} as const;

export const ENGINE_CHEVRON_SIZE = 14;

/** What the approval menu can set. It never grants edit or delete automation; Chat settings can. */
export const REVIEW_EVERY_CHANGE: AutoApprove = { writes: false, edits: false, deletes: false };
export const AUTO_APPROVE_NEW_BLOCKS: AutoApprove = { writes: true, edits: false, deletes: false };

export const MODEL_CONTROLS_TEXT = {
  model: 'Model',
  noModel: 'Choose a model',
  unknownModel: 'This model',
  effort: 'Effort',
  settings: 'Settings',
  engineTitle: 'Status and restart controls',
  engineButton: 'Engine',
  engine: {
    browserLocal: 'Engine: Browser local',
    ollama: 'Engine: Bridge · Ollama',
    cli: 'Engine: Bridge CLI',
    bridge: 'Engine: Bridge',
  },
  web: {
    title: 'Web search',
    on: (provider: string) =>
      `Web search is on: ${provider} may search the internet for this chat. Click to turn it off.`,
    off: (provider: string) => `Web search is off for this chat. Click to let ${provider} search the internet.`,
    unavailable: (provider: string) => `Web search is unavailable for ${provider} in this bridge.`,
    labelOn: 'Web search on',
    labelOff: 'Web search off',
    labelUnavailable: (provider: string) => `Web search unavailable for ${provider}`,
  },
  kraken: {
    title: 'Kraken mode',
    on: 'Kraken mode is on for the next message: a separate agent follows the links in your notes first, and searches the web when the globe is on. Click to turn it off.\n\nRight click for settings',
    off: 'Kraken mode: send a separate agent deep into linked notes, and the web when the globe is on, before the next message is answered. It uses many more tokens.\n\nRight click for settings',
  },
  planner: {
    title: 'Plan first',
    on: 'Plan first is on for the next message: a separate agent of the same model reads your notes and plans it, then the work starts. Click to turn it off.',
    off: 'Plan first: let a separate agent of the same model read and plan the next message before the work starts. It uses more tokens.',
  },
  fastTitle: 'Fast mode: up to 2.5× faster, paid from your usage credits at higher rates, not from your plan',
  permission: {
    review: 'Review changes',
    additions: 'Auto-approve new blocks',
    all: 'Auto-approve all changes',
    custom: 'Custom auto-approval',
    inherited: (label: string) => `Global: ${label}`,
  },
  permissionMenu: {
    heading: 'Change approval for this chat',
    reviewTitle: 'Keep every proposed write, edit and delete on a review card',
    additionsTitle: 'New blocks, tasks and pages can skip review. Edits, moves and deletes always require review.',
    moreHeading: 'More control',
    settings: 'Chat settings…',
    settingsTitle: 'Approval rules and backup model for this chat',
  },
} as const;

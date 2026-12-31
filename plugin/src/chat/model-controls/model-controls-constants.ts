import type { AutoApprove } from '../../contracts/plugin-contracts';

export const CONTINUE_TEXT = {
  label: 'Continue',
  title: 'Resume after usage limits and check unfinished work',
  on: 'On',
  enable: 'Enable continue mode',
  enableDetail: 'Resume after limits reset and check for unfinished work. Uses extra model calls.',
  checker: 'Who checks progress',
  currentModel: 'Current model',
  differentModel: (provider: string) => `Different model (${provider})`,
  differentDetail: (provider: string) =>
    `${provider} gets the request, text files and replies. At its limit, the current model takes over checks.`,
  checkerUnavailable: (provider: string) => `${provider} is unavailable, so the current model checks.`,
  checkModel: (provider: string) => `${provider} check model`,
  checkEffort: 'Check effort',
  second: 'Use second provider',
  secondDetail: (provider: string) => `If you hit a limit, send this request and its attachments to ${provider}.`,
  secondUnavailable: (provider: string) => `${provider} is unavailable.`,
  model: (provider: string) => `${provider} model`,
  noModel: 'Unavailable',
  effort: 'Effort',
  effortName: 'Second provider effort',
  share: 'Pass current chat context',
  shareDetail: (provider: string) =>
    `Share this chat’s history and progress for this request. Include local messages only if already shared with ${provider}.`,
} as const;

export const MODEL_CONTROLS_CLASS = {
  continueModel: 'lsai-continue-model',
  continuePicker: 'lsai-pill',
  model: 'lsai-pill lsai-model',
  effort: 'lsai-pill lsai-effort',
  engine: 'lsai-pill lsai-engine',
  settings: 'lsai-icon lsai-open-settings',
  search: 'lsai-round lsai-search-settings',
  fast: 'lsai-round lsai-fast',
  on: 'lsai-on',
} as const;

export const ENGINE_CHEVRON_SIZE = 14;

/** What holds until the plugin settings say otherwise, and always for the browser engine. */
export const REVIEW_EVERY_CHANGE: AutoApprove = { writes: false, edits: false, deletes: false };

export const MODEL_CONTROLS_TEXT = {
  model: 'Model',
  noModel: 'Choose a model',
  unknownModel: 'This model',
  effort: 'Effort',
  settings: 'Settings',
  engineName: 'Engine',
  engineTitle: 'Status and restart controls',
  engine: {
    browserLocal: 'Engine: Browser local',
    ollama: 'Engine: Orchestrator · Ollama',
    cli: 'Engine: Orchestrator CLI',
    orchestrator: 'Engine: Orchestrator',
  },
  web: {
    unavailable: (provider: string) => `Web search is unavailable for ${provider} in this orchestrator.`,
  },
  search: {
    label: (mode: string) => `Search: ${mode}`,
    changed: (mode: string) => `${mode}, changed for this chat`,
    ownSettings: 'this chat’s own settings',
    withoutAgent: 'How this chat searches your notes and the web. Click for the modes and limits.',
    withAgent:
      'A separate agent searches before each message is answered, which uses many more tokens. Click for the modes and limits.',
  },
  fastTitle: 'Fast mode: up to 2.5× faster, paid from your usage credits at higher rates, not from your plan',
  permission: {
    review: 'Review changes',
    additions: 'Auto-approve new blocks',
    all: 'Auto-approve all changes',
    custom: 'Custom auto-approval',
  },
} as const;

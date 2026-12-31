import type { SystemPromptId } from '../../../../core/src/contracts/system-prompts.ts';
import { SETTINGS_CLASS } from '../settings-section/settings-section-constants.ts';

export const SYSTEM_PROMPT_CLASS = {
  card: SETTINGS_CLASS.card,
  choices: 'lsai-system-prompts',
  choice: 'lsai-system-prompt',
  radio: 'lsai-system-prompt-radio',
  name: 'lsai-system-prompt-name',
  about: 'lsai-system-prompt-about',
  button: SETTINGS_CLASS.button,
} as const;

/** The radio buttons of one card belong together through this name. */
export const SYSTEM_PROMPT_RADIO_NAME = 'lsai-system-prompt';

/** How soon the card asks again while the Orchestrator doesn't answer. */
export const RETRY_MS = 5_000;

export const SYSTEM_PROMPT_ABOUT: Readonly<Record<SystemPromptId, string>> = {
  companion:
    'The default. Thinks along: brings up notes you did not mention, objects, and helps with ideas and learning. Does tasks too.',
  'companion-and-tasks':
    'Finishes the task first, then adds the one thought that helps it most. Thinks along when you bring a question or an idea.',
  tasks:
    'Gets things done: finished results, what stands in the way, and the next step. Keeps its own ideas short unless you ask.',
};

export const SYSTEM_PROMPT_TEXT = {
  group: 'System prompt',
  read: 'Read this prompt',
  readTitle: 'Show the whole text the AI gets',
  saving: 'Saving…',
  saved: 'Saved. Used from your next message.',
  saveFailed: (message: string) => `Not saved: ${message}`,
  readFailed: (message: string) => `Could not load it: ${message}`,
  noAnswer: 'the Orchestrator did not answer.',
  noOrchestrator: 'Set up the Orchestrator first: it sends the system prompt to the models.',
  offlineOrchestrator: 'The Orchestrator is not answering. Start it below, under Orchestrator service.',
  outdatedOrchestrator: 'This Orchestrator is older than the panel. Restart it below, under Orchestrator service.',
  editHint: 'To change it, open Global prompt in the chat panel and unfold System prompt.',
  dialogTitle: (name: string, isEdited: boolean) => (isEdited ? `${name} (edited)` : name),
} as const;

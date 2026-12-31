import { SETTINGS_CLASS } from '../settings-section/settings-section-constants.ts';

export const API_KEY_CLASS = {
  card: SETTINGS_CLASS.card,
  rows: 'lsai-api-key-rows',
  status: 'lsai-api-key-status',
  row: 'lsai-api-key-row',
  name: 'lsai-api-key-name',
  label: 'lsai-api-key-label',
  state: 'lsai-api-key-state',
  stateSaved: 'is-set',
  controls: 'lsai-api-key-controls',
  input: `${SETTINGS_CLASS.input} lsai-api-key-input`,
  saveButton: SETTINGS_CLASS.mainButton,
  removeButton: SETTINGS_CLASS.button,
  /** Keeps the Remove column aligned in rows without a key; the button is there but unseen. */
  removePlaceholder: `${SETTINGS_CLASS.button} lsai-api-key-placeholder`,
  linkButton: SETTINGS_CLASS.button,
} as const;

export const API_KEY_INPUT = { type: 'password', autocomplete: 'off' } as const;

/** An Orchestrator without the API-key routes answers 404. */
export const OUTDATED_ORCHESTRATOR_ERROR = /not found|404/i;

export const API_KEY_TEXT = {
  saved: 'Saved',
  savedUnencrypted: 'Saved, not encrypted',
  unencryptedHint:
    'This computer’s password store did not work, so the key is in a plain file that only your user account can open.',
  notSet: 'Not set',
  replacePlaceholder: 'Paste a new key to replace it',
  newPlaceholder: 'Paste a key',
  inputLabel: (provider: string) => `${provider} API key`,
  save: 'Save',
  remove: 'Remove',
  removeTitle: (provider: string) => `Delete the ${provider} key from this computer`,
  getKey: 'Get a key',
  checking: 'Checking which keys are saved…',
  saving: (provider: string) => `Saving the ${provider} key…`,
  savedNotice: (provider: string) => `${provider} key saved. It appears in the Model menu now.`,
  removedNotice: (provider: string) => `${provider} key removed.`,
  saveFailed: 'Could not save the key.',
  removeFailed: 'Could not remove the key.',
  noOrchestrator: 'Set up the Orchestrator first: it keeps your keys.',
  outdatedOrchestrator:
    'This Orchestrator is older than the panel. Restart it from Engine, then reopen Settings to add keys.',
  offlineOrchestrator: 'The Orchestrator is not answering. Start it, then reopen Settings to add keys.',
} as const;

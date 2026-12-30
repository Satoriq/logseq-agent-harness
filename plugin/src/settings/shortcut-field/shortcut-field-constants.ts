export const SHORTCUT_FIELD_CLASS = {
  field: 'lsai-shortcut',
  label: 'lsai-shortcut-label',
  keys: 'lsai-shortcut-keys',
  hint: 'lsai-shortcut-hint',
} as const;

export const SHORTCUT_FIELD_TEXT = {
  record: 'Record',
  recording: 'Press the keys…',
  recordingHint: 'Escape cancels.',
  unsaved: 'Not saved yet: press Save.',
  cancel: 'Cancel',
  clear: 'Clear',
  reset: 'Reset',
  save: 'Save',
  off: 'Off',
  saved: 'Saved.',
  failed: (why: string) => `Not saved: ${why}`,
  /** Two fields have the same buttons, so each says whose it is. */
  buttonTitle: (button: string, label: string) => `${button}: ${label}`,
} as const;

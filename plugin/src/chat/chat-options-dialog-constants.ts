export const CHAT_OPTIONS_CLASS = {
  field: 'lsai-field',
  fieldText: 'lsai-field-text',
  fieldPicker: 'lsai-field-pick',
  fieldStack: 'lsai-field lsai-field-stack',
  settingTitle: 'lsai-setting-title',
  hint: 'lsai-hint',
  switchButton: 'lsai-switch-btn',
  switch: 'lsai-switch',
  switchOn: 'lsai-on',
  input: 'lsai-input',
  instructions: 'lsai-input lsai-chat-instructions',
  form: 'lsai-dialog-form',
  primaryAction: 'lsai-primary',
} as const;

export const CHAT_OPTIONS_ROLE = { switch: 'switch' } as const;

export const CHAT_OPTIONS_COMPACT = [
  { value: 'auto', label: 'Auto' },
  { value: '200k', label: '200k tokens' },
  { value: '500k', label: '500k tokens' },
  { value: '1M', label: '1M tokens' },
] as const;

export const CHAT_OPTIONS_LIMIT = {
  instructionsCharacters: 4_000,
  instructionsRows: 3,
} as const;

export const CHAT_OPTIONS_TEXT = {
  close: 'Close',
  compactAt: 'Auto-compact at',
  compactAtHint: 'Compaction summarizes earlier messages. Auto uses the model’s limit.',
  instructions: 'Instructions for this chat',
  instructionsPlaceholder: 'For example: answer in Ukrainian.',
  apply: 'Apply to this chat',
  applyHint: 'Use these in this chat only',
} as const;

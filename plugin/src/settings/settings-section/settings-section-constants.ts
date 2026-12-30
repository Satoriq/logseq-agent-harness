/** Logseq's own class on the plugin-settings page; the section watcher only works while it is open. */
export const LOGSEQ_SETTINGS_PAGE_CLASS = 'cp__plugins-settings-inner';

/** Logseq renders each plugin-settings heading with its schema key in this attribute. */
export const LOGSEQ_SETTING_KEY_ATTRIBUTE = 'data-key';

/** The look every card on the settings page shares (`styles/settings-page.css`). */
export const SETTINGS_CLASS = {
  card: 'lsai-settings-card',
  title: 'lsai-settings-title',
  hint: 'lsai-settings-hint',
  warning: 'lsai-settings-warning',
  error: 'lsai-settings-error',
  checkbox: 'lsai-settings-checkbox',
  input: 'lsai-settings-input',
  button: 'lsai-settings-button',
  mainButton: 'lsai-settings-button lsai-settings-button-main',
  deleteButton: 'lsai-settings-button lsai-settings-button-danger',
} as const;

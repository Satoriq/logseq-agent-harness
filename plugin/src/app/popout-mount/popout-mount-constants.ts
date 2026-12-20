/**
 * The chat in its own Logseq window. Logseq opens a real window only for `about:blank`
 * (its `setWindowOpenHandler`), and Electron takes `alwaysOnTop` and the sizes below from the features string.
 */
export const POPOUT_WINDOW = {
  url: 'about:blank',
  name: 'logseq-ai-chat',
} as const;

/** Feature names Electron 42 reads from `window.open`'s features string. Sizes are the outer size. */
export const POPOUT_FEATURE = {
  left: 'left',
  top: 'top',
  width: 'width',
  height: 'height',
  minWidth: 'minWidth',
  minHeight: 'minHeight',
  alwaysOnTop: 'alwaysOnTop',
} as const;

export const POPOUT_FEATURE_ENABLED = 'yes';

/** Resizing fires many events; the bounds are saved once it settles. */
export const POPOUT_SAVE_DELAY_MS = 400;

export const POPOUT_CLASS = {
  window: 'lsai-popout-window',
  panel: 'lsai-popout',
} as const;

/** What the pop-out copies from Logseq's page so the panel's CSS looks the same there. */
export const POPOUT_THEME = {
  themeAttribute: 'data-theme',
  macClass: 'is-mac',
  /** Logseq changes these on its `<html>` when the user picks another theme or accent colour. */
  watchedAttributes: ['data-theme', 'class', 'data-color'],
  variables: ['--ls-primary-background-color', '--ls-primary-text-color', '--ls-error-text-color'],
} as const;

export const POPOUT_TEXT = {
  title: 'Logseq AI',
  openFailed: 'Logseq AI could not open its own window, so the chat stays in Logseq.',
} as const;

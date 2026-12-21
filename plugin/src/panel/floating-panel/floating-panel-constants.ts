export const FLOAT_CLASS = {
  panel: 'lsai-floating',
  pinned: 'lsai-pinned',
  handle: 'lsai-float-handle',
  menuButton: 'lsai-icon lsai-float-menu',
  settings: 'lsai-float-settings',
} as const;

export const FLOAT_STYLE = {
  x: '--lsai-float-x',
  y: '--lsai-float-y',
  width: '--lsai-float-width',
  height: '--lsai-float-height',
  opacity: '--lsai-float-opacity',
} as const;

export const FLOAT_TEXT = {
  float: 'Float chat',
  dock: 'Dock chat',
  menu: 'Floating chat settings',
  pin: 'Always on top',
  /** "Always on top" is inside Logseq's page, so it cannot mean above other apps. */
  pinScope: "Above Logseq's own sidebars and pages. For other apps, open the chat in its own window.",
  opacity: 'Idle opacity',
  hint: 'Hover over chat for full opacity.',
  resize: 'Drag to resize',
  popOut: 'Open chat in its own window, above other apps',
  popIn: 'Put chat back into Logseq',
  toApp: 'Show or hide the chat in the Logseq AI app, above every app and desktop',
  /** What Logseq's window allows the pop-out, and what it does not. */
  popOutLimits:
    "Its own window stays above other apps, on one desktop only, with Logseq's title bar, and closes with Logseq.",
} as const;

/** The window menu's notes for the floating panel inside Logseq. */
export const FLOAT_MENU_TEXT = {
  menu: FLOAT_TEXT.menu,
  pinNote: FLOAT_TEXT.pinScope,
  notes: [FLOAT_TEXT.hint, FLOAT_TEXT.popOutLimits],
} as const;

export const MIN_OPACITY = 20;

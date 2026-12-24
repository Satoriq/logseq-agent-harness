export const SCENE_CLASS = {
  figure: 'lsai-scene',
  paper: 'lsai-scene-paper',
  drawing: 'lsai-scene-svg',
  actions: 'lsai-scene-actions',
  action: 'lsai-scene-action',
} as const;

export const SCENE_TEXT = {
  name: 'Drawing',
  copyExcalidraw: 'Copy for Excalidraw',
  copyExcalidrawTitle: 'Then paste on an Excalidraw canvas to edit it',
  copyDrawio: 'Copy for diagrams.net',
  copyDrawioTitle: 'Then paste on a diagrams.net canvas to edit it',
  copied: 'Copied',
  copyFailed: 'Could not copy',
  unreadable: 'Drawing source (it could not be drawn)',
} as const;

export const SCENE_LAYOUT = {
  margin: 24,
  strokeWidth: 1.8,
  cornerRadius: 10,
  labelGapY: 8,
  charWidthRatio: 0.56,
  labelPadding: 12,
  minCharsPerLine: 4,
  dashes: '7 5',
} as const;

/** How long the button says that it copied. */
export const COPIED_MS = 1_500;

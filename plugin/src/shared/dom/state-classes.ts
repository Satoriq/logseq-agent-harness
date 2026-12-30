/** Styling classes that many components share. Feature classes stay in each feature's constants file. */
export const STATE_CLASS = {
  hint: 'lsai-hint',
  good: 'lsai-good',
  bad: 'lsai-bad',
  dot: 'lsai-dot',
} as const;

/** Marks that the shared styles react to. */
export const STATE_ATTRIBUTE = {
  /** What a click is opening right now, for folding.css. */
  opening: 'data-lsai-opening',
} as const;

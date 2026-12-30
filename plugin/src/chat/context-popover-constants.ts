export const CONTEXT_POPOVER_CLASS = {
  root: 'lsai-context-pop',
  anchorOpen: 'lsai-open',
  heading: 'lsai-context-head',
  title: 'lsai-context-title',
  copy: 'lsai-context-copy',
  sections: 'lsai-context-sections',
  section: 'lsai-context-section',
  rightSection: 'lsai-context-right',
  conversationSection: 'lsai-context-conversation',
  sectionTitle: 'lsai-context-section-title',
  source: 'lsai-context-source',
  sourceValue: 'lsai-context-source-value',
  toggle: 'lsai-context-toggle',
  toggleWords: 'lsai-context-toggle-words',
  toggleName: 'lsai-context-toggle-name',
  toggleHint: 'lsai-context-toggle-hint',
  failure: 'lsai-bad',
  /** A name with its control beside it. */
  field: 'lsai-context-field',
  picker: 'lsai-field-pick',
  switch: 'lsai-switch',
  switchOn: 'lsai-on',
  compression: 'lsai-context-compress',
  compressionButton: 'lsai-context-compress-button',
  usage: 'lsai-context-usage',
} as const;

export const CONTEXT_POPOVER_ROLE = {
  dialog: 'dialog',
  switch: 'switch',
} as const;

export const CONTEXT_POPOVER_KEY = { close: 'Escape' } as const;

export const CONTEXT_POPOVER_LAYOUT = {
  outsideListenerDelayMs: 0,
  sourceIconSize: 14,
} as const;

export const CONTEXT_POPOVER_TEXT = {
  dialogLabel: 'Context sources',
  title: 'Context',
  description: 'Full text is shared only with your next message.',
  leftSection: 'Main page',
  rightSection: 'Right sidebar',
  conversationSection: 'Conversation',
  zoomedBlock: 'Zoomed block',
  noPageOpen: 'No page open',
  checkingRightSidebar: 'Checking the right sidebar…',
  noRightSidebarPages: 'No pages open in the right sidebar',
  collapsedSuffix: ' (collapsed)',
  sourceSeparator: ' · ',
  addMetadata: 'Page metadata',
  metadataHint: 'Name, tags, properties and dates',
  fullPageText: 'Full page text',
  rightMetadata: 'Metadata for pages',
  rightMetadataHint: 'Names, tags, properties and dates',
  rightText: 'Full text of pages',
  textHint: 'Only blocks your privacy rules allow',
  includeCollapsed: 'Include collapsed pages',
  includeCollapsedHint: 'Use the same settings for closed pages',
  noReportedContext: 'Token usage unavailable',
  compressing: 'Compacting…',
  compress: 'Compact now',
  compressTitle: (modelLabel: string): string =>
    `${modelLabel} summarizes the earlier part of this chat, so later messages have more room`,
  compressed: 'Conversation compacted.',
  compressedAbout: (before: string, after: string): string => `Compacted from about ${before} to ${after} tokens.`,
  compressFailed: 'Could not compact this chat.',
  contextUsage: (used: string, window: string, percentage: number): string =>
    `${used} of ${window} tokens used (${percentage}%)`,
} as const;

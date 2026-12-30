export const MARKDOWN_CLASS = {
  chip: 'lsai-chip',
  citation: 'lsai-citation',
  tableWrap: 'lsai-table-wrap',
  table: 'lsai-table',
  mermaidFallback: 'lsai-mermaid-fallback',
  mermaidFallbackTitle: 'lsai-mermaid-fallback-title',
  pre: 'lsai-pre',
  code: 'lsai-code',
  muted: 'lsai-muted',
  url: 'lsai-url',
  heading: 'lsai-h',
  list: 'lsai-list',
  quote: 'lsai-quote',
  drawing: 'lsai-drawing',
  picture: 'lsai-picture',
  pictureButton: 'lsai-picture-button',
  viewer: 'lsai-picture-viewer',
  viewerClose: 'lsai-icon lsai-picture-viewer-close',
} as const;

export const MARKDOWN_LIMIT = {
  /** Model headings start at h3 so they never outrank the panel's own. */
  headingLevelOffset: 2,
  maxHeadingLevel: 6,
  maxListDepth: 6,
  listIndentEm: 1.1,
  spacesPerListLevel: 2,
} as const;

export const DRAWING_LIMIT = { chars: 64_000, elements: 512, depth: 16 } as const;

export const MARKDOWN_TEXT = {
  drawing: 'Generated drawing',
  citation: (number: number) => `[${number}]`,
  openCited: 'Open the note this comes from',
  openPage: (title: string) => `Open page "${title}"`,
  image: (alt: string) => `[image: ${alt || 'no description'}]`,
  openPicture: (description: string) => `View full screen: ${description || 'picture'}`,
  picture: 'Picture',
  closePicture: 'Close (Esc)',
  linkChip: (label: string) => `${label} ↗`,
  linkUrl: (url: string) => ` (${url})`,
  openUrl: (url: string) => `Open ${url} in your browser`,
  mermaidUnsupported: 'Mermaid source (this diagram type is not supported yet)',
} as const;

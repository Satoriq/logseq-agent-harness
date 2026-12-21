export const PAGE_WRITE_TEXT = {
  createTitle: 'Create a page?',
  renameTitle: 'Rename a page?',
} as const;

export function inRecycleBinMessage(title: string): string {
  return `"${title}" is in Logseq's recycle bin. The user must restore it or delete it permanently there, or choose another name.`;
}

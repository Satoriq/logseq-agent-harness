/** Writes text to the system clipboard. False when the host has no clipboard or refuses the write. */
export async function copyText(doc: Document, text: string): Promise<boolean> {
  const clipboard = doc.defaultView?.navigator.clipboard;
  if (!clipboard) return false;

  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    // Clipboard access is the host's permission decision; callers offer a manual copy instead.
    return false;
  }
}

/**
 * Copies through whichever document has the focus, since the clipboard refuses one that is in the background:
 * with the chat in its own window, Logseq's page is. Falls back to the first.
 */
export function copyTextFromFocused(documents: readonly Document[], text: string): Promise<boolean> {
  const doc = documents.find((candidate) => candidate.hasFocus()) ?? documents[0];
  return doc ? copyText(doc, text) : Promise.resolve(false);
}

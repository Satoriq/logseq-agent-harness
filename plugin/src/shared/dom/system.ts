/** Logseq sets this class on its page on a Mac; the pop-out and the helper app copy it. */
const MAC_CLASS = 'is-mac';
const MAC_PLATFORM = 'Mac';
/** Keys with a sign of their own on a Mac keyboard. */
const MAC_KEY_SIGN: ReadonlyMap<string, string> = new Map([['Enter', '↩']]);

export function isMacOS(doc: Document): boolean {
  return (
    doc.documentElement.classList.contains(MAC_CLASS) ||
    doc.defaultView?.navigator.platform.startsWith(MAC_PLATFORM) === true
  );
}

/** A shortcut as this computer's keyboard has it: `⌘S` on a Mac, `Ctrl+S` elsewhere. */
export function shortcutLabel(doc: Document, key: string): string {
  return isMacOS(doc) ? `⌘${MAC_KEY_SIGN.get(key) ?? key}` : `Ctrl+${key}`;
}

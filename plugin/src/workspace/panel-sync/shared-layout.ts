import { activateTab, addTab, allGroups, allTabs, closeTab, parseLayout } from '../tab-layout/index.ts';
import type { LayoutNode, Tab } from '../tab-layout/index.ts';

/** Browser-local chats run only inside Logseq; the app can't show them. */
function isLocalTab(tab: Tab): boolean {
  return tab.engine === 'plugin';
}

/** The layout the panels share: without browser-local tabs. Null when nothing else is open. */
export function sharedLayoutText(text: string): string | null {
  let layout: LayoutNode | null = parseLayout(text);

  for (const tab of layout ? allTabs(layout).filter(isLocalTab) : []) {
    layout = layout && closeTab(layout, tab.id);
  }

  return layout ? JSON.stringify(layout) : null;
}

/**
 * The other panel's layout with this panel's browser-local tabs added back at the end of its first group,
 * keeping the tab that was active there.
 */
export function withLocalTabs(sharedText: string, localText: string | undefined): string {
  const shared = parseLayout(sharedText);
  const firstGroup = shared ? allGroups(shared)[0] : undefined;
  if (!shared || !firstGroup) return localText ?? sharedText;

  const local = localText ? parseLayout(localText) : null;
  let merged: LayoutNode = shared;

  for (const tab of local ? allTabs(local).filter(isLocalTab) : []) merged = addTab(merged, firstGroup.id, tab);

  return JSON.stringify(activateTab(merged, firstGroup.active));
}

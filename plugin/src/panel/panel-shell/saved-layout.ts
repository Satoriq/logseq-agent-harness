import {
  activateTab,
  addTab,
  allGroups,
  allTabs,
  createTabLayoutId,
  newGroup,
  parseLayout,
} from '../../workspace/tab-layout/index.ts';
import type { LayoutNode } from '../../workspace/tab-layout/index.ts';
import type { CarriedDraft } from './carried-drafts.ts';
import type { Engines } from './engines.ts';
import type { PanelDeps } from './types.ts';
import { createTab } from './tab-workspace.ts';

/** The tabs as you left them, fitted to the engines and chats there are now; one empty tab otherwise. */
export function restoreLayout(
  saved: string | undefined,
  engines: Pick<Engines, 'adoptTab' | 'preferredEngine'>,
  drafts?: ReadonlyMap<string, CarriedDraft>,
): LayoutNode {
  let layout = layoutWithDrafts(saved, drafts);

  layout ??= newGroup(createTabLayoutId(), createTab(engines.preferredEngine()));
  for (const tab of allTabs(layout)) engines.adoptTab(tab);

  return layout;
}

/**
 * Older native builds used the Orchestrator Ollama id for their browser-local Qwen route. Upgrades that
 * exact persisted model pick before Orchestrator's real Ollama provider gets a chance to interpret it.
 */
export function upgradeSavedProvider(prefs: PanelDeps['prefs'], engines: Engines): void {
  const saved = prefs.get();
  const provider = engines.legacyLocalProvider(saved.provider, saved.model);
  if (provider) prefs.set({ provider });
}

function layoutWithDrafts(saved: string | undefined, drafts?: ReadonlyMap<string, CarriedDraft>) {
  let layout = saved ? parseLayout(saved) : null;
  const known = new Set(layout ? allTabs(layout).map((tab) => tab.id) : []);

  if (!drafts) return layout;

  for (const { tab } of drafts.values()) {
    if (!tab || known.has(tab.id)) continue;

    const first = layout && allGroups(layout)[0];
    layout =
      layout && first ? activateTab(addTab(layout, first.id, tab), first.active) : newGroup(createTabLayoutId(), tab);
  }

  return layout;
}

import { SHARED_PREFERENCE_KEYS } from '../../../core/src/contracts/panel-state.ts';
import type { SharedLayout, SharedPreferences } from '../../../core/src/contracts/panel-state.ts';
import { prefStore } from '../../../plugin/src/settings/persisted-preferences/index.ts';
import type { StoredPrefs } from '../../../plugin/src/settings/persisted-preferences/index.ts';
import type { PrefStore } from '../../../plugin/src/settings/persisted-preferences/types.ts';
import { PREFERENCES_STORAGE_KEY } from './helper-renderer-constants.ts';

/**
 * The app panel's preferences, in the window's own storage under the names Logseq uses. The plugin's shared
 * preferences and the newer of the two panels' tabs are written over them before each panel is built.
 */

function readStored(storage: Storage): StoredPrefs {
  try {
    const saved: unknown = JSON.parse(storage.getItem(PREFERENCES_STORAGE_KEY) ?? '{}');
    return saved !== null && typeof saved === 'object' ? (saved as StoredPrefs) : {};
  } catch {
    return {};
  }
}

function writeStored(storage: Storage, stored: StoredPrefs): void {
  storage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(stored));
}

/** A fresh store for each panel; `onLayout` hears every tab change. */
export function preferencesIn(storage: Storage, onLayout: (layoutText: string) => void): PrefStore {
  return prefStore(
    () => readStored(storage),
    (patch) => {
      writeStored(storage, { ...readStored(storage), ...patch });
      if (patch.prefLayout) onLayout(patch.prefLayout);
    },
  );
}

/** The app's own copy of the plugin's preferences; a key the plugin no longer has is removed here too. */
function withSharedPreferences(stored: StoredPrefs, shared: SharedPreferences): StoredPrefs {
  const updated: Record<string, unknown> = { ...stored };

  for (const key of SHARED_PREFERENCE_KEYS) {
    if (shared[key] === undefined) Reflect.deleteProperty(updated, key);
    else updated[key] = shared[key];
  }

  return updated as StoredPrefs;
}

/** Writes what Logseq shared over the app's preferences. True when anything the panel shows changed. */
export function takeSharedState(
  storage: Storage,
  change: { preferences: SharedPreferences; layout: SharedLayout | null },
): boolean {
  const stored = readStored(storage);
  const updated = withSharedPreferences(stored, change.preferences);
  if (change.layout) updated.prefLayout = change.layout.text;

  const isChanged = JSON.stringify(updated) !== JSON.stringify(stored);
  if (isChanged) writeStored(storage, updated);

  return isChanged;
}

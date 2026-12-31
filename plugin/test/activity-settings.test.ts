import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activitySettingsRows } from '../src/chat/chat-view/activity-settings.ts';
import { prefStore } from '../src/settings/persisted-preferences/index.ts';
import type { StoredPrefs } from '../src/settings/persisted-preferences/index.ts';
import type { MenuRow } from '../src/shared/popup-menu/index.ts';

type Item = Extract<MenuRow, { kind: 'item' }>;

function menuFor(saved: StoredPrefs) {
  let changes = 0;
  const prefs = prefStore(
    () => saved,
    (patch) => Object.assign(saved, patch),
  );
  const rows = () =>
    activitySettingsRows({ prefs, onChange: () => (changes += 1) }).filter((row): row is Item => row.kind === 'item');
  return { rows, changes: () => changes };
}

const shown = (rows: Item[]) => Object.fromEntries(rows.map(({ label, on }) => [label, on]));

test('a new panel shows thinking and token counts, and folds only the floating chat', () => {
  assert.deepEqual(shown(menuFor({}).rows()), {
    Thinking: true,
    Actions: true,
    'Keep all steps open': false,
    'Turn inspector': false,
    'Token counts': true,
    'Fold when the answer finishes': true,
    'Fold details in docked chat': false,
    'Fold details in floating chat': true,
  });
});

test('choices made on the old settings page still count', () => {
  const saved: StoredPrefs = {
    ...{ activityDetail: 'detailed', showTurnInspector: true },
    ...{ collapseFullActivity: true, collapseFloatingActivity: false },
  };
  assert.deepEqual(Object.values(shown(menuFor(saved).rows())), [true, true, true, true, true, true, true, false]);
});

test('every switch is saved, tells the panel, and can be put back', () => {
  const saved: StoredPrefs = {};
  const menu = menuFor(saved);
  const before = shown(menu.rows());
  const opposite = Object.fromEntries(Object.entries(before).map(([label, on]) => [label, !on]));

  // The menu stays open between clicks, so the same rows are used twice.
  const rows = menu.rows();
  for (const row of rows) row.pick();
  assert.deepEqual(shown(menu.rows()), opposite);
  assert.deepEqual(saved, {
    autoFoldActivity: false,
    ...{
      showActions: false,
      showThinking: false,
      activityDetail: 'detailed',
      showTurnInspector: true,
      showTokenUsage: false,
    },
    ...{ collapseFullActivity: true, collapseFloatingActivity: false },
  });

  for (const row of rows) row.pick();
  assert.deepEqual(shown(menu.rows()), before);
  assert.equal(menu.changes(), rows.length * 2);
});

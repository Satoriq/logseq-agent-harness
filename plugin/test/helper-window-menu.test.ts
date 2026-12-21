import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_HELPER_SETTINGS } from '../../core/src/contracts/helper-app.ts';
import { AppWindowMenu } from '../../helper/src/renderer/window-menu.ts';

test('app pins immediately and persists rapid changes in order without idle opacity', async () => {
  const applied: boolean[] = [];
  const saved: boolean[] = [];
  let settings = { ...DEFAULT_HELPER_SETTINGS };
  const menu = new AppWindowMenu(
    {
      helperWindowSettings: async () => settings,
      saveHelperWindowSettings: async (change) => {
        settings = { ...settings, ...change };
        saved.push(settings.alwaysOnTop);
        return settings;
      },
    },
    (value) => applied.push(value),
  );
  menu.configure({ pinned: false });
  menu.configure({ pinned: true });
  assert.deepEqual(applied, [false, true]);
  await menu.load();
  assert.deepEqual(saved, applied);
  assert.deepEqual(menu.state, { pinned: true });
});

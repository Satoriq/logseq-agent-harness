import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_HELPER_SETTINGS,
  parseHelperReport,
  parseHelperSettings,
} from '../../core/src/contracts/helper-app.ts';

test('settings saved before the voice shortcut existed get its default', () => {
  const { voiceShortcut, ...earlier } = DEFAULT_HELPER_SETTINGS;
  assert.equal(parseHelperSettings(earlier).voiceShortcut, voiceShortcut);
});

test('a voice shortcut can be changed, turned off, and falls back to the default when it is not one', () => {
  assert.equal(parseHelperSettings({ voiceShortcut: 'Control+M' }).voiceShortcut, 'Control+M');
  assert.equal(parseHelperSettings({ voiceShortcut: '' }).voiceShortcut, '');
  for (const wrong of ['M', 'Shift+M', 'Control+Banana', 7]) {
    assert.equal(parseHelperSettings({ voiceShortcut: wrong }).voiceShortcut, DEFAULT_HELPER_SETTINGS.voiceShortcut);
  }
});

test('one combination never does both: the window keeps it', () => {
  const { shortcut, voiceShortcut } = parseHelperSettings({ shortcut: 'Control+M', voiceShortcut: 'Control+M' });
  assert.equal(shortcut, 'Control+M');
  assert.equal(voiceShortcut, '');
});

test('a report may leave out the voice shortcut, and an unknown state of it is dropped', () => {
  assert.deepEqual(parseHelperReport({ shortcut: 'registered' }), { shortcut: 'registered' });
  assert.deepEqual(parseHelperReport({ shortcut: 'registered', voiceShortcut: 'maybe' }), { shortcut: 'registered' });
  assert.deepEqual(parseHelperReport({ shortcut: 'none', voiceShortcut: 'failed', voiceShortcutProblem: 'taken' }), {
    shortcut: 'none',
    voiceShortcut: 'failed',
    voiceShortcutProblem: 'taken',
  });
});

test('the shortcut combination is off until it is turned on', () => {
  assert.equal(parseHelperSettings({}).shortcutCombination, false);
  assert.equal(parseHelperSettings({ shortcutCombination: 'yes' }).shortcutCombination, false);
  assert.equal(parseHelperSettings({ shortcutCombination: true }).shortcutCombination, true);
});

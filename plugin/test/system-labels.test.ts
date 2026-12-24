import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isMacOS, shortcutLabel } from '../src/shared/dom/system.ts';

/** A page as `isMacOS` reads it: the classes on `<html>` and what the browser says it runs on. */
function page(platform: string | null, classes: string[] = []): Document {
  return {
    documentElement: { classList: { contains: (name: string) => classes.includes(name) } },
    defaultView: platform === null ? null : { navigator: { platform } },
  } as unknown as Document;
}

test('shortcuts are written as on the keyboard of this computer', () => {
  assert.equal(shortcutLabel(page('MacIntel'), 'S'), '⌘S');
  assert.equal(shortcutLabel(page('MacIntel'), 'Enter'), '⌘↩');
  assert.equal(shortcutLabel(page('Win32'), 'S'), 'Ctrl+S');
  assert.equal(shortcutLabel(page('Linux x86_64'), 'Enter'), 'Ctrl+Enter');
});

test('Logseq’s own class says it is a Mac, also in a page without a window', () => {
  assert.equal(isMacOS(page(null, ['is-mac'])), true);
  assert.equal(isMacOS(page(null)), false);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BlockEntity } from '@logseq/libs/dist/LSPlugin';
import { contextBlocks, isContextShortcut } from '../src/app/context-blocks.ts';

test('context shortcut prefers the edited block, then hover, then the entire selection', async () => {
  const block = (uuid: string) => ({ uuid }) as BlockEntity;
  let editing: string | boolean = 'editing';
  const editor = {
    checkEditing: async () => editing,
    getBlock: async (uuid: string) => (uuid === 'gone' ? null : block(uuid)),
    getCurrentBlock: async () => block('current'),
    getSelectedBlocks: async () => [block('one'), block('two')],
  };
  assert.deepEqual(await contextBlocks(editor, 'hover'), [block('editing')]);
  editing = true;
  assert.deepEqual(await contextBlocks(editor, 'hover'), [block('current')]);
  editing = false;
  assert.deepEqual(await contextBlocks(editor, 'hover'), [block('hover')]);
  assert.deepEqual(await contextBlocks(editor, 'gone'), [block('one'), block('two')]);
  assert.deepEqual(await contextBlocks(editor, null), [block('one'), block('two')]);
});

test('only Command Shift V takes the context shortcut', () => {
  const event = { metaKey: true, shiftKey: true, code: 'KeyV' } as KeyboardEvent;
  assert.ok(isContextShortcut(event));
  assert.equal(isContextShortcut({ ...event, shiftKey: false }), false);
  assert.equal(isContextShortcut({ ...event, metaKey: false }), false);
  assert.equal(isContextShortcut({ ...event, isComposing: true }), false);
});

import { sendInput } from '../src/chat/chat-view/outgoing-message.ts';
import { prefStore } from '../src/settings/persisted-preferences/index.ts';
import type { StoredPrefs } from '../src/settings/persisted-preferences/index.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AutoApprove } from '../src/contracts/plugin-contracts.ts';

test('every chat follows the plugin settings, also one saved with approval rules of its own', () => {
  const stored: StoredPrefs = {};
  const prefs = prefStore(
    () => stored,
    () => {},
  );
  const approveAll: AutoApprove = { writes: true, edits: true, deletes: true };
  const chatOptions = { auto: approveAll };
  const controls = {
    providerId: 'codex',
    chatOptions,
    get globalAuto() {
      return prefs.get().chatApprovalDefaults;
    },
  } as Parameters<typeof sendInput>[1];
  const send = () => sendInput({ text: 'Hi', attachments: [] }, controls, []).options?.auto;
  assert.deepEqual(send(), { writes: false, edits: false, deletes: false });
  stored.chatAutoWrites = true;
  stored.chatAutoDeletes = true;
  assert.deepEqual(send(), { writes: true, edits: false, deletes: true });
});

import { chatCommand, withCommand } from '../../core/src/contracts/chat-commands.ts';
import { chatMenuRows } from '../src/chat/chat-view/composer-menus.ts';

test('chat commands preserve the draft and replace each other', () => {
  let draft = 'Sort trips';
  const actions = {
    isBrowserLocal: false,
    isPreviewDisabled: false,
    isChatDisabled: false,
    preview() {},
    saveChat() {},
    command: (command: 'goal' | 'plan') => {
      draft = withCommand(command, draft);
    },
  };
  const rows = chatMenuRows(actions);
  for (const command of ['plan', 'goal']) {
    const row = rows.find((item) => item.kind === 'item' && item.label.endsWith('/' + command));
    assert.ok(row?.kind === 'item');
    row.pick();
    assert.equal(draft, `/${command} Sort trips`);
    assert.equal(chatCommand(draft), command);
  }
  assert.equal(chatCommand('/planner'), undefined);
  assert.equal(chatMenuRows({ ...actions, isBrowserLocal: true }).length, 1);
});

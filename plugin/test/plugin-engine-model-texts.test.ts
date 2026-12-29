import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { GNode } from '../../core/src/graph/graph-entities.ts';
import { PLUGIN_ENGINE_NATIVE_READ_ONLY_BASE_SYSTEM_PROMPT } from '../src/engine/native-system-prompt.ts';
import { blockRefMark } from '../src/engine/read-only/block-ref-constants.ts';
import { PluginEngineAppendHandleStore } from '../src/engine/reviewed-append-write/index.ts';

/**
 * A whole request to these models holds 1,536 tokens, and the first thing left out of a longer one is
 * the notes. Every sentence in the rules costs note text, so shorten something before raising this.
 */
const MAX_RULES_CHARS = 2_000;

const BLOCK = '00000000-0000-4000-8000-000000000001';

test('the rules of the small models leave room for notes', () => {
  assert.ok(PLUGIN_ENGINE_NATIVE_READ_ONLY_BASE_SYSTEM_PROMPT.length <= MAX_RULES_CHARS);
});

test('the rules show a block reference as get_page prints it', () => {
  assert.ok(PLUGIN_ENGINE_NATIVE_READ_ONLY_BASE_SYSTEM_PROMPT.includes(blockRefMark('b2')));
});

test('a block reference works alone and as the whole mark, and only in its own turn', () => {
  const store = new PluginEngineAppendHandleStore();
  const reference = store.bind('chat-1', 'turn-1', { uuid: BLOCK } as GNode);

  for (const written of [reference, blockRefMark(reference), `ref:${reference}`]) {
    assert.equal(store.resolve('chat-1', 'turn-1', written), BLOCK, written);
  }

  assert.throws(() => store.resolve('chat-1', 'turn-2', reference), /unavailable in this turn/u);

  for (const other of ['b9', BLOCK, `((${BLOCK}))`, `${reference} b2`]) {
    assert.throws(() => store.resolve('chat-1', 'turn-1', other), /unavailable in this turn/u, other);
  }
});

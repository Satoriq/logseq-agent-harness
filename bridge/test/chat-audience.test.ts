import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { StoredMessage } from '../src/chats/chat-store/index.ts';
import { seesAll, wasRefused } from '../src/memory/chat-memory/audience.ts';

const claude = { id: 'claude', locality: 'cloud' } as const;
const codex = { id: 'codex', locality: 'cloud' } as const;
const ollama = { id: 'ollama', locality: 'local' } as const;
const providers = [claude, codex, ollama];

function message(provider: { id: string; locality: 'cloud' | 'local' }, id: number): StoredMessage {
  return {
    id: String(id),
    role: 'user',
    ts: id,
    parts: [{ type: 'text', text: 'x' }],
    meta: { provider: provider.id, locality: provider.locality, turnId: String(id) },
  };
}

test('a "no" on the share card keeps the chat out of the summary; a "yes" or no question does not', () => {
  const messages = [message(claude, 1), message(claude, 2)];
  assert.equal(wasRefused(messages, { codex: { asked: 2, upTo: 0 } }, providers), true);
  assert.equal(wasRefused(messages, { codex: { asked: 2, upTo: 1 } }, providers), true, 'only the start was shared');
  assert.equal(wasRefused(messages, { codex: { asked: 2, upTo: 2 } }, providers), false);
  assert.equal(wasRefused(messages, {}, providers), false);
  assert.equal(wasRefused(messages, { claude: { asked: 2, upTo: 0 } }, providers), false, 'they were its own');
  assert.equal(wasRefused(messages, { ollama: { asked: 2, upTo: 0 } }, providers), false, 'a local model sees all');
  assert.equal(
    wasRefused(messages, { gone: { asked: 2, upTo: 0 } }, providers),
    true,
    'an unknown one counts as cloud',
  );
});

test('a provider may summarize only a chat it can already read', () => {
  const messages = [message(claude, 1), message(codex, 2)];
  assert.equal(seesAll(messages, {}, codex), false);
  assert.equal(seesAll(messages, { codex: { asked: 1, upTo: 1 } }, codex), true);
  assert.equal(seesAll(messages, {}, ollama), true);
});

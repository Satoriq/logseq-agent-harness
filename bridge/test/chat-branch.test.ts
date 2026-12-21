import assert from 'node:assert/strict';
import { mkdtemp, readdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ChatStore, messageText } from '../src/chats/chat-store/index.ts';
import type { ChatMeta, Locality, StoredMessage } from '../src/chats/chat-store/index.ts';
import { TurnRunner } from '../src/chats/turn-runner/index.ts';
import { AuditLog } from '../src/observability/audit-log/index.ts';
import { wasRefused } from '../src/memory/chat-memory/audience.ts';
import type { Provider } from '../src/providers/provider-types.ts';

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'lsai-branch-'));
  const store = new ChatStore(dir);
  const seen = new Map<string, string[]>();
  const fake = (id: string, locality: Locality): Provider => ({
    id,
    label: id,
    locality,
    models: async () => [{ id: 'm', label: 'm', efforts: ['auto'] }],
    runTurn: async (request) => {
      seen.set(id, request.messages.map(messageText));
      request.emit({ type: 'text.delta', text: `from ${id}` });
      return { stopReason: 'end' };
    },
  });
  const providers = [fake('claude', 'cloud'), fake('ollama', 'local')];
  const turns = new TurnRunner({ store, providers, audit: new AuditLog(join(dir, 'audit.jsonl')), epoch: 'e' });
  const say = async (chatId: string, text: string, providerId: string): Promise<void> => {
    await (
      await turns.start(chatId, { text, providerId, model: 'm', effort: 'auto', contextUuids: [] })
    ).done;
  };
  const chat = await store.create('Plans');
  const reload = async (): Promise<ChatMeta> => (await store.get(chat.id)) as ChatMeta;
  return { dir, store, turns, providers, chat, say, seen, reload };
}

const replies = (messages: StoredMessage[]): StoredMessage[] => messages.filter(({ role }) => role === 'assistant');

test('a branch has the messages up to the reply, and the original does not change', async () => {
  const { dir, store, chat, say, reload } = await setup();
  await say(chat.id, 'one', 'claude');
  await say(chat.id, 'two', 'claude');
  await store.update(chat.id, {
    options: { instructions: 'Be brief' },
    claudeSessionId: 'session',
    claudeSessions: ['session'],
    aiCreated: ['block'],
    saved: { page: 'Saved', upTo: 2 },
  });
  const before = await store.messages(chat.id);

  const result = await store.branch(await reload(), replies(before)[0]!.id);
  assert.ok(result);
  const { chat: branch } = result;
  const copied = await store.messages(branch.id);
  assert.deepEqual(copied.map(messageText), ['one', 'from claude']);
  assert.deepEqual(
    copied.map(({ ts, meta }) => ({ ts, meta })),
    before.slice(0, 2).map(({ ts, meta }) => ({ ts, meta })),
  );
  assert.notEqual(copied[0]!.id, before[0]!.id);
  assert.equal(branch.title, 'Branch: Plans');
  assert.equal(branch.provider, 'claude');
  assert.equal(branch.options?.instructions, 'Be brief');
  for (const key of ['claudeSessionId', 'claudeSessions', 'aiCreated', 'saved', 'queue'] as const) {
    assert.equal(branch[key], undefined, `${key} stays with the original`);
  }
  assert.equal((await stat(join(dir, `${branch.id}.jsonl`))).mode & 0o777, 0o600);

  await say(branch.id, 'another way', 'claude');
  assert.deepEqual(await store.messages(chat.id), before);
  await store.remove(chat.id);
  assert.equal((await store.messages(branch.id)).length, 4, 'a branch outlives its original');
});

test('a branch hides from a cloud model what the original hid', async () => {
  const { store, turns, chat, say, seen, reload } = await setup();
  await say(chat.id, 'private question', 'ollama');
  const result = await store.branch(await reload(), replies(await store.messages(chat.id))[0]!.id);
  const { id } = result!.chat;
  assert.deepEqual(await turns.shareState(id, 'claude'), { ask: true, unseen: 2, local: true });
  await say(id, 'next', 'claude');
  assert.deepEqual(seen.get('claude'), ['next']);
});

test('a "no" on the share card stays a "no", and a "yes" covers only the copied messages', async () => {
  const { store, turns, providers, chat, say, seen, reload } = await setup();
  await say(chat.id, 'first', 'ollama');
  const [reply] = replies(await store.messages(chat.id));
  await turns.share(chat.id, 'claude', false);
  const refused = (await store.branch(await reload(), reply!.id))!.chat;
  assert.equal((await turns.shareState(refused.id, 'claude')).ask, false);
  assert.equal(wasRefused(await store.messages(refused.id), refused.shares ?? {}, providers), true);

  await say(chat.id, 'second', 'ollama');
  await turns.share(chat.id, 'claude', true);
  const allowed = (await store.branch(await reload(), reply!.id))!.chat;
  assert.deepEqual(allowed.shares?.claude, { asked: 2, upTo: 2 });
  await say(allowed.id, 'later and private', 'ollama');
  await say(allowed.id, 'next', 'claude');
  assert.deepEqual(seen.get('claude'), ['first', 'from ollama', 'next']);
});

test('only a stored reply can be branched from, and a refusal leaves no file', async () => {
  const { dir, store, chat, say, reload } = await setup();
  await say(chat.id, 'one', 'claude');
  const [question] = await store.messages(chat.id);
  const files = await readdir(dir);
  assert.equal(await store.branch(await reload(), question!.id), null);
  assert.equal(await store.branch(await reload(), '00000000-0000-4000-8000-000000000000'), null);
  assert.deepEqual(await readdir(dir), files);
});

test('the end of a turn names the stored reply', async () => {
  const { store, turns, chat, say } = await setup();
  await say(chat.id, 'one', 'claude');
  const end = (await store.activities(chat.id)).find((event) => event.type === 'turn.end');
  assert.equal(end?.type === 'turn.end' && end.data.messageId, replies(await store.messages(chat.id))[0]!.id);
  void turns;
});

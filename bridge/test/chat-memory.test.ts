import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stat } from 'node:fs/promises';
import { FakeOllama } from './fixtures/fake-ollama.ts';
import { writeRuntime } from './fixtures/worker-runtime.ts';
import { shutdown } from '../src/http/bridge-http-server/index.ts';
import { compactTarget } from '../src/memory/chat-memory/model.ts';
import { IDLE_MS } from '../src/memory/chat-memory/state.ts';
import { pastChatTools } from '../src/memory/past-chats-tools.ts';
import { validChanges } from '../src/memory/chat-memory/graph.ts';

const reply = {
  sentence: 'A chat about tea',
  summary: 'We discussed brewing tea.',
  topics: [{ replace: [], text: 'Tea: brewing' }],
  suggestions: [{ kind: 'add', topic: 'Drinks', text: 'Prefers tea', quote: 'I prefer tea' }],
};
test('idle archive, readable levels, persistent approval, local marking and cleanup', async (t) => {
  const ollama = new FakeOllama();
  const w = await writeRuntime(await ollama.start(), undefined, { withMemory: true });
  t.after(async () => {
    await shutdown(w.rt.server);
    await ollama.stop();
  });
  const memory = w.rt.chatMemory!;
  const { id } = (await w.api('POST', '/v1/chats', { title: 'Tea' })).json.chat;
  ollama.script = [{ content: 'OK' }, { content: JSON.stringify(reply) }];
  const turn = await w.rt.turns.start(id, {
    text: 'I prefer tea [[link]] @ai #tag',
    providerId: 'ollama',
    model: 'gemma4:12b',
    effort: 'auto',
    contextUuids: [],
  });
  await turn.done;
  const future = Date.now() + IDLE_MS + 1;
  await memory.tick(future);
  assert.equal(ollama.chats.length, 1);
  const settings = { cloud: true, local: true, model: null, limit: 2000 };
  assert.equal((await w.api('POST', '/v1/settings', { chatMemory: settings })).status, 200);
  await memory.tick();
  assert.equal(ollama.chats.length, 1);
  await memory.tick(future);
  const entry = memory.journal.state.entries[0]!;
  assert.equal(entry.count, 2, JSON.stringify(entry));
  assert.equal((await stat(w.paths.chatMemory)).mode & 0o777, 0o600);
  assert.equal((await stat(w.paths.memorySuggestions)).mode & 0o777, 0o600);
  assert.equal((await memory.topics('cloud'))[0]?.text, 'Tea: brewing');
  const [list, read] = pastChatTools(memory);
  const context = { locality: 'cloud' as const };
  assert.match((await list!.run({}, context)).text, /chat about tea/);
  assert.doesNotMatch((await list!.run({}, { ...context, chatId: id })).text, /chat about tea/);
  assert.match((await read!.run({ ids: [id] }, context)).text, /discussed brewing/);
  const full = (await read!.run({ ids: [id], full: true }, context)).text;
  assert.match(full, /I prefer tea/);
  assert.doesNotMatch(full, /\[\[|@ai|#tag/);
  const card = (await w.api('GET', '/v1/memory-suggestions')).json.cards[0];
  assert.equal(card.local, true);
  const res = await w.api('POST', '/v1/memory-suggestions/' + card.id, { decision: 'apply' });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal((await memory.cards()).length, 0);
  assert.ok([...w.logseq.byId.values()].some((record) => record.title === 'Prefers tea'));
  await w.rt.store.remove(id);
  for (let i = 0; i < 100 && memory.busy; i++) await new Promise((resolve) => setTimeout(resolve, 10));
  await memory.tick();
  assert.equal((await memory.topics('cloud')).length, 0);
});
test('topic limits and compacting targets', () => {
  assert.deepEqual([500, 1000, 1500, 2000].map(compactTarget), [250, 500, 1000, 1500]);
  assert.equal(
    validChanges([{ id: '1', text: 'a '.repeat(400) }], [{ replace: [], text: 'b' }], () => false),
    false,
  );
  assert.equal(
    validChanges([{ id: '1', text: 'a '.repeat(400) }], [{ replace: ['1'], text: 'b' }], () => false),
    true,
  );
});

import { Journal } from '../src/memory/chat-memory/state.ts';
import type { TestContext } from 'node:test';
async function setup(t: TestContext) {
  const ollama = new FakeOllama();
  const w = await writeRuntime(await ollama.start(), undefined, { withMemory: true });
  t.after(async () => {
    await shutdown(w.rt.server);
    await ollama.stop();
  });
  const memory = w.rt.chatMemory!;
  const settings = { cloud: true, local: true, model: null, limit: 2000 };
  await w.api('POST', '/v1/settings', { chatMemory: settings });
  async function send(id: string, text = 'I prefer tea') {
    const turn = await w.rt.turns.start(id, {
      text,
      providerId: 'ollama',
      model: 'gemma4:12b',
      effort: 'auto',
      contextUuids: [],
    });
    await turn.done;
  }
  const create = async (title = 'Tea') => (await w.api('POST', '/v1/chats', { title })).json.chat.id as string;
  const idle = async () => {
    for (let i = 0; i < 200 && memory.busy; i++) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(memory.busy, false);
  };
  const tick = async () => {
    await idle();
    await memory.tick(Date.now() + IDLE_MS + 5);
  };
  return { w, memory, create, send, ollama, idle, tick };
}
test('a new chat ends the previous chat, suggestions survive reloading and denial persists', async (t) => {
  const { memory, create, send, ollama, idle, w } = await setup(t);
  const first = await create();
  ollama.script = [{ content: 'OK' }, { content: JSON.stringify(reply) }];
  await send(first);
  await send(await create('another'));
  await idle();
  assert.equal(memory.journal.state.entries[0]?.count, 2);
  assert.equal(memory.journal.state.entries[1]?.count, 0);
  const loaded = new Journal(w.paths);
  await loaded.ready;
  assert.equal(loaded.cards.length, 1);
  await memory.decision(loaded.cards[0]!.id, false);
  const again = new Journal(w.paths);
  await again.ready;
  assert.equal(again.cards.length, 0);
  assert.equal(again.book('AI Sandbox').denied[0]?.text, 'Prefers tea');
});
test('failed writes retry cached JSON, continuation appends and banned words revoke the archive', async (t) => {
  const { memory, create, send, ollama, tick, w } = await setup(t);
  const id = await create();
  ollama.script = [{ content: 'OK' }, { content: JSON.stringify(reply) }];
  await send(id);
  const dependencies = memory.options.dependencies;
  const run = dependencies.run;
  dependencies.run = async (request) => {
    if (request.command.join(' ') === 'upsert block') throw new Error('fake');
    return run(request);
  };
  await tick();
  dependencies.run = run;
  const entry = memory.journal.state.entries[0]!;
  assert.ok(entry.pending);
  await tick();
  assert.equal(ollama.chats.length, 2);
  assert.equal(entry.blocks.length, 2);
  const root = entry.root;
  const topic = (await memory.topics('cloud'))[0]!;
  ollama.script.push(
    { content: 'Sure' },
    { content: JSON.stringify({ ...reply, topics: [{ replace: [topic.id], text: 'Tea: brewing and milk' }] }) },
  );
  await send(id, 'Milk too');
  await tick();
  assert.equal(entry.root, root);
  assert.equal(entry.blocks.length, 4);
  assert.equal((await memory.topics('cloud'))[0]?.text, 'Tea: brewing and milk');
  assert.equal(JSON.parse(ollama.chats.at(-1).messages.at(-1).content).messages.length, 2);
  await w.api('POST', '/v1/settings', { bannedWords: ['Milk'] });
  await tick();
  assert.equal(entry.deleted, true);
  assert.equal((await memory.cards()).length, 0);
  assert.equal((await memory.topics('cloud')).length, 0);
  assert.equal(ollama.chats.length, 4);
});
test('banned title and mixed graphs prevent any model request', async (t) => {
  const { memory, create, send, ollama, tick, w } = await setup(t);
  ollama.script = [{ content: 'OK' }];
  await w.api('POST', '/v1/settings', { bannedWords: ['blocked'] });
  await send(await create('blocked'));
  await tick();
  assert.equal(ollama.chats.length, 1);
  const id = await create();
  await send(id);
  await w.rt.store.append(id, { role: 'user', parts: [{ type: 'text', text: 'other' }], meta: { graph: 'Other' } });
  await tick();
  assert.equal(ollama.chats.length, 2);
  assert.equal(memory.journal.state.entries.at(-1)?.deleted, true);
});

import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { snapshot, offer } from '../src/memory/chat-memory/cards.ts';

test('compaction reviews visible lines, retains originals on failed insertion and backs up accepted text', async (t) => {
  const { memory, create, send, ollama, tick, w, idle } = await setup(t);
  const id = await create();
  ollama.script = [{ content: 'OK' }, { content: JSON.stringify({ ...reply, suggestions: [] }) }];
  await send(id);
  await tick();
  const archive = await memory.archive();
  const entry = memory.journal.state.entries[0]!;
  const page = 1700;
  const entities = w.logseq.byId;
  entities.set(page, { id: page, title: 'AI Memory', name: 'ai memory', uuid: randomUUID() });
  for (let i = 1; i <= 8; i++)
    entities.set(page + i, {
      id: page + i,
      uuid: randomUUID(),
      title: 'Fact ' + i + ' ' + 'word '.repeat(80),
      page,
      parent: page,
    });
  entities.set(page + 9, { id: page + 9, uuid: randomUUID(), title: 'excluded phrase', page, parent: page });
  await w.api('POST', '/v1/settings', { bannedWords: ['excluded'] });
  await w.api('POST', '/v1/settings', { chatMemory: { cloud: true, local: true, model: null, limit: 500 } });
  ollama.script.push({ content: JSON.stringify([{ topic: 'Facts', text: 'Shorter memory' }]) });
  await memory.checkSize(archive, entry);
  const card = (await memory.cards())[0]!;
  assert.equal(card.kind, 'compact');
  assert.doesNotMatch(card.before, /excluded/);
  assert.doesNotMatch(JSON.stringify(ollama.chats.at(-1)), /excluded/);
  const dependencies = memory.options.dependencies;
  const run = dependencies.run;
  dependencies.run = async (request) => {
    if (request.command.join(' ') === 'upsert block') throw new Error('fake failure');
    return run(request);
  };
  await assert.rejects(memory.decision(card.id, true));
  await idle();
  assert.ok(entities.has(page + 1));
  dependencies.run = run;
  await memory.decision(card.id, true);
  await idle();
  assert.match(await readFile(w.paths.memoryBackup, 'utf8'), /Fact 1/);
  assert.ok(entities.has(page + 9));
  assert.ok(!entities.has(page + 1));
  assert.ok([...entities.values()].some((record) => record.title === 'Shorter memory'));
});
test('update and remove use the approved text and refuse edits made since review', async (t) => {
  const { memory, create, send, ollama, tick, w, idle } = await setup(t);
  const id = await create();
  ollama.script = [{ content: 'OK' }, { content: JSON.stringify(reply) }];
  await send(id);
  await tick();
  await memory.decision((await memory.cards())[0]!.id, true);
  await idle();
  const archive = await memory.archive();
  const entry = memory.journal.state.entries[0]!;
  const lines = await snapshot(archive, 'local', () => false);
  const target = lines.find((l) => l.text === 'Prefers tea')!;
  const entity = [...w.logseq.byId.values()].find((record) => record.uuid === target.id)!;
  const propose = (kind: 'update' | 'remove', text: string) => {
    entry.pending = { ...reply, suggestions: [{ kind, topic: target.topic, text, id: target.id, quote: 'tea' }] };
    offer(archive, entry, { lines, source: 'local' });
    delete entry.pending;
    return memory.journal.cards[0]!.id;
  };
  const update = propose('update', 'Usually prefers tea');
  entity.title = 'Edited';
  await assert.rejects(memory.decision(update, true));
  assert.equal(entity.title, 'Edited');
  entity.title = target.text;
  await memory.decision(update, true);
  await idle();
  assert.equal(entity.title, 'Usually prefers tea');
  target.text = entity.title;
  const remove = propose('remove', '');
  await memory.decision(remove, true);
  await idle();
  assert.equal(w.logseq.byId.has(entity.id), false);
});

test('a chat removed while the model works cannot produce an archive or a suggestion', async (t) => {
  const { memory, create, send, ollama, tick, w } = await setup(t);
  const id = await create();
  ollama.script = [{ content: 'OK' }];
  await send(id);
  const provider = w.rt.turns.providers().find((p) => p.id === 'ollama')!;
  let calls = 0;
  provider.complete = async () => {
    calls++;
    await w.rt.store.remove(id);
    return JSON.stringify(reply);
  };
  await tick();
  await tick();
  assert.equal(calls, 1);
  assert.equal((await memory.cards()).length, 0);
  assert.equal(
    [...w.logseq.byId.values()].some((node) => node.name === 'ai chats memory'),
    false,
  );
});

test('a user-deleted entry is not rebuilt and its remaining topics disappear', async (t) => {
  const { memory, create, send, ollama, tick, w } = await setup(t);
  ollama.script = [{ content: 'OK' }, { content: JSON.stringify(reply) }];
  const id = await create();
  await send(id);
  await tick();
  const archive = await memory.archive();
  const entry = memory.journal.state.entries[0]!;
  await archive.write(id, { uuid: entry.root! }, true);
  await send(id, 'and coffee');
  await tick();
  assert.equal(ollama.chats.length, 3);
  assert.equal((await memory.cards()).length, 0);
  assert.equal((await memory.topics('cloud')).length, 0);
  assert.ok(![...w.logseq.byId.values()].some((node) => node.title === reply.sentence));
});

test('a hidden archive page is absent from prompts and both levels of chat retrieval', async (t) => {
  const { memory, create, send, ollama, tick, w } = await setup(t);
  ollama.script = [{ content: 'OK' }, { content: JSON.stringify(reply) }];
  const id = await create();
  await send(id);
  await tick();
  const page = [...w.logseq.byId.values()].find((node) => node.name === 'ai chats memory')!;
  page.tags = [195];
  const [list, read] = pastChatTools(memory);
  const context = { locality: 'cloud' as const };
  assert.equal((await memory.topics(context.locality)).length, 0);
  assert.doesNotMatch((await list!.run({}, context)).text, /tea/i);
  assert.doesNotMatch((await read!.run({ ids: [id] }, context)).text, /tea/i);
  assert.doesNotMatch((await read!.run({ ids: [id], full: true }, context)).text, /tea/i);
});

test('a banned file body never reaches the memory model or the archive', async (t) => {
  const { memory, create, ollama, tick, w } = await setup(t);
  const id = await create();
  ollama.script = [{ content: 'OK' }];
  const turn = await w.rt.turns.start(id, {
    text: 'File',
    attachments: [{ type: 'file', name: 'tea.txt', text: 'excluded phrase' }],
    providerId: 'ollama',
    model: 'gemma4:12b',
    effort: 'auto',
    contextUuids: [],
  });
  await turn.done;
  await w.api('POST', '/v1/settings', { bannedWords: ['excluded'] });
  await tick();
  assert.equal(ollama.chats.length, 1);
  assert.equal(memory.journal.state.entries[0]?.root, undefined);
});

for (const keep of [true, false]) {
  test(`deleting a chat clears suggestions and ${keep ? 'keeps' : 'removes'} its archive`, async (t) => {
    const { w, memory, create, send, ollama, tick } = await setup(t);
    const id = await create();
    ollama.script = [{ content: 'OK' }, { content: JSON.stringify(reply) }];
    await send(id);
    await tick();
    assert.equal((await memory.cards()).length, 1);
    const action = keep ? 'delete-keep-archive' : 'delete';
    const response = await w.api('POST', `/v1/chats/${id}/${action}`, {});
    assert.equal(response.status, 200, JSON.stringify(response.json));
    await tick();
    await tick();
    assert.ok(!(await w.rt.store.get(id)));
    assert.equal((await memory.cards()).length, 0);
    assert.equal((await memory.topics('cloud')).length, keep ? 1 : 0);
    const [list] = pastChatTools(memory);
    assert.equal((await list!.run({}, { locality: 'cloud' })).text.includes('chat about tea'), keep);
    const journal = new Journal(w.paths);
    await journal.ready;
    assert.equal(Boolean(journal.state.entries[0]?.retained), keep);
  });
}

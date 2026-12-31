import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { formatDate } from '../../core/src/graph/graph-entities.ts';
import { CHAT_PAGE, CHAT_TOPICS_HEADING, FULL_CHAT_HEADING } from '../../core/src/contracts/chat-memory.ts';
import { APPS_CHAT_ID } from '../../core/src/contracts/fixed-chats.ts';
import type { ProjectAccess, ToolContext, ToolTurnMode } from '../../core/src/contracts/tool.ts';
import { GraphReader } from '../src/graph/graph-reader/index.ts';
import { shutdown } from '../src/http/orchestrator-http-server/index.ts';
import { IDLE_MS } from '../src/memory/chat-memory/state.ts';
import { ownSavedChat, savedChatsByRoot } from '../src/memory/past-chats-tools.ts';
import { Policy } from '../src/policy/privacy-policy/index.ts';
import { NoteSources } from '../src/rag/note-sources.ts';
import type { NoteRecipient } from '../src/rag/note-sources.ts';
import { PanelNoteSearch, searchKnowledgeTool } from '../src/rag/panel-note-search.ts';
import { ToolRunner } from '../src/tools/tool-runner/index.ts';
import { FakeLogseq, sampleEntities } from './fixtures/fake-graph.ts';
import type { FakeOptions } from './fixtures/fake-graph.ts';
import { FakeOllama } from './fixtures/fake-ollama.ts';
import { writeRuntime } from './fixtures/worker-runtime.ts';

const APPLES = 'a558ac4e-ae05-43f3-af22-f167c5f56975';
const PRIVATE_TAG = 195;
const PAGE = 9200;
const TOPICS = 9201;
const TEA = { root: 9210, summary: 9211, full: 9212, question: 9213, answer: 9214 };
const ASKING = { root: 9220, summary: 9221 };
const uuid = (id: number) => `10000000-0000-4000-8000-${String(id).padStart(12, '0')}`;
const uuidsOf = (found: readonly { uuid: string }[]) => found.map((source) => source.uuid);
const refsTo = (...ids: number[]) => ids.map((id) => ({ uuid: uuid(id), ordinal: 0 }));

type Row = NonNullable<FakeOptions['entities']>[number];

/** The page with two saved chats: one about tea, and an earlier part of the chat that asks. */
function chatPage(patches: Record<number, Partial<Row>> = {}): Row[] {
  const row = (id: number, title: string, parent: number): Row => ({
    ...{ id, uuid: uuid(id), title, page: PAGE, parent, order: String(id) },
    ...patches[id],
  });
  return [
    { id: PAGE, uuid: uuid(PAGE), title: CHAT_PAGE, name: CHAT_PAGE.toLowerCase(), ...patches[PAGE] },
    row(TOPICS, CHAT_TOPICS_HEADING, PAGE),
    row(TEA.root, 'How to brew green tea', PAGE),
    row(TEA.summary, 'Green tea tastes best at 80 degrees.', TEA.root),
    row(TEA.full, `${FULL_CHAT_HEADING} (2026-12-20, opus)`, TEA.root),
    row(TEA.question, 'You: why is my tea bitter?', TEA.full),
    row(TEA.answer, 'Claude: the water was too hot.', TEA.full),
    row(ASKING.root, 'OwnChatCanary', PAGE),
    row(ASKING.summary, 'OwnChatCanary summary', ASKING.root),
  ];
}

const SAVED = new Map([
  [
    uuid(TEA.root),
    { id: 'tea-chat', day: '2026-12-20', summary: uuid(TEA.summary), messages: [uuid(TEA.question), uuid(TEA.answer)] },
  ],
]);
const PANEL_CHAT: NoteRecipient = { locality: 'cloud', chatId: 'asking', isPanelChat: true };

function sources(patches: Record<number, Partial<Row>> = {}, maxChatAnswers?: number) {
  const graph = new FakeLogseq({ entities: [...sampleEntities(), ...chatPage(patches)] });
  const reader = new GraphReader({ run: graph.run, graph: 'AI Sandbox' });
  const pagesRead: number[] = [];
  const readPage = reader.pageBlocksWithChains.bind(reader);
  reader.pageBlocksWithChains = (id) => {
    pagesRead.push(id);
    return readPage(id);
  };

  const notes = new NoteSources({
    reader,
    policy: new Policy({ deny: [], allow: [] }),
    ensureGraph: async () => undefined,
    savedChats: {
      others: async (chatId) => (chatId === 'asking' ? SAVED : new Map()),
      own: async (chatId) => (chatId === 'asking' ? uuid(ASKING.root) : undefined),
      owners: async () => new Map(),
    },
    ...(maxChatAnswers === undefined ? {} : { maxChatAnswers: async () => maxChatAnswers }),
  });
  return { notes, pagesRead };
}

test('a summary and a question keep their place among the notes, and an answer comes last, by itself', async () => {
  const { notes, pagesRead } = sources({ [TEA.full]: { title: `${FULL_CHAT_HEADING} (2026-12-20, opus)` } });
  const apples = { uuid: APPLES, ordinal: 0 };
  const { text, sources: found } = await notes.render([...refsTo(TEA.answer, TEA.root), apples], PANEL_CHAT);
  assert.deepEqual(uuidsOf(found), [uuid(TEA.root), APPLES, uuid(TEA.answer)]);
  assert.match(text, /^\[3\] AI chats memory › How to brew green tea › Full chat \(2026-12-20, opus\)/mu);
  assert.match(text, /the water was too hot\.\n\(past chat of 2026-12-20, id "tea-chat"\)/u);
  assert.doesNotMatch(text, /why is my tea bitter/u, 'an answer is one block, not a conversation');
  assert.ok(!pagesRead.includes(PAGE), 'the long page with all chats is never read as a whole');
});

test('a found question brings the answer after it once, unless the model may not read that', async () => {
  const { text, sources: found } = await sources().notes.render(refsTo(TEA.question, TEA.answer), PANEL_CHAT);
  assert.match(text, /why is my tea bitter\?\n\(past chat of[^]*the water was too hot\./u);
  assert.deepEqual(uuidsOf(found), [uuid(TEA.question), uuid(TEA.answer)]);

  const hidden = sources({ [TEA.answer]: { tags: [PRIVATE_TAG] } });
  const alone = await hidden.notes.render(refsTo(TEA.question), PANEL_CHAT);
  assert.match(alone.text, /why is my tea bitter\?\n\(past chat of/u);
  assert.doesNotMatch(alone.text, /too hot/u);
});

test('the answer to a found question starts with the part of it that was found', async () => {
  const long = `Claude: ${'Kettles and cups. '.repeat(150)}Cool the water to 80 degrees.`;
  const { notes } = sources({ [TEA.answer]: { title: long } });
  const [question] = refsTo(TEA.question);
  assert.doesNotMatch((await notes.render([question!], PANEL_CHAT)).text, /Cool the water/u);
  const { text } = await notes.render([question!, { uuid: uuid(TEA.answer), ordinal: 3 }], PANEL_CHAT);
  assert.match(text, /Cool the water/u);
});

test('the setting decides how many answers come, and 0 leaves them out but not the questions', async () => {
  const refs = [...refsTo(TEA.answer), { uuid: APPLES, ordinal: 0 }];
  assert.match((await sources({}, 1).notes.render(refs, PANEL_CHAT)).text, /too hot/u);
  const { sources: found } = await sources({}, 0).notes.render(refs, PANEL_CHAT);
  assert.deepEqual(uuidsOf(found), [APPLES]);
  assert.match((await sources({}, 0).notes.render(refsTo(TEA.question), PANEL_CHAT)).text, /tea bitter/u);
});

test('the answers after found questions take no room from the notes', async () => {
  const long = { title: `Claude: ${'Hot water draws out more tannin. '.repeat(100)}` };
  const refs = [...refsTo(TEA.question), { uuid: APPLES, ordinal: 0 }];
  const { text } = await sources({ [TEA.answer]: long }).notes.render(refs, PANEL_CHAT);
  const without = await sources({ [TEA.answer]: { tags: [PRIVATE_TAG] } }).notes.render(refs, PANEL_CHAT);
  assert.ok(text.length > without.text.length);
  const apples = without.text.slice(without.text.indexOf('[2]') + 3);
  assert.ok(text.endsWith(apples), 'the note after it is as long as without the answer');
});

test('the sentence about a chat comes with its summary', async () => {
  const { text } = await sources().notes.render(refsTo(TEA.root), PANEL_CHAT);
  assert.match(text, /How to brew green tea[^]*80 degrees/u);
  assert.doesNotMatch(text, /too hot|Next to it/u);
  assert.doesNotMatch(text, /read_past_chats/u, 'how to read more stands once, in the system prompt');
});

test('the asking chat itself, the topics and the heading over the messages are never results', async () => {
  const { text } = await sources().notes.render(
    refsTo(ASKING.root, ASKING.summary, TOPICS, TEA.full, PAGE),
    PANEL_CHAT,
  );
  assert.equal(text, '');
});

/** A project that every note belongs to, so only the rule about its chats can leave one out. */
function projectWith(chats?: readonly number[], isLimit = false): ProjectAccess {
  const project = { uuid: uuid(1), isLimit, members: async () => ({ has: () => true }) };
  const roots = chats && new Set(chats.map(uuid));
  return { ...project, ...(roots ? { chats: async () => roots } : {}) } as unknown as ProjectAccess;
}

test('an app that reads like a cloud chat finds past chats, but not once it is tied to a project', async () => {
  const desktop: NoteRecipient = { locality: 'cloud', chatId: 'asking', client: 'claude-desktop', readsLikeChat: true };
  const textFor = async (more: Partial<NoteRecipient>) =>
    (await sources().notes.render(refsTo(TEA.root, TEA.answer), { ...desktop, ...more })).text;
  assert.match(await textFor({}), /green tea[^]*too hot/u);
  assert.equal(await textFor({ project: projectWith([TEA.root]) }), '');
  assert.equal(await textFor({ readsLikeChat: false }), '');
});

test('an app that is tied to a project finds the chats of that project, however many there are', async () => {
  const many = Array.from({ length: 600 }, (_, index) => uuid(50_000 + index));
  const ownChats = async () => new Set([...many, uuid(TEA.root)]);
  const app: NoteRecipient = { locality: 'cloud', chatId: 'asking', client: 'claude-code', ownChats };
  const textFor = async (more: Partial<NoteRecipient>) =>
    (await sources().notes.render(refsTo(TEA.root, TEA.question), { ...app, ...more })).text;
  assert.match(await textFor({}), /green tea[^]*tea bitter/u);
  assert.match(await textFor({ project: projectWith(undefined, true) }), /green tea/u);
  assert.equal(await textFor({ ownChats: async () => new Set([uuid(ASKING.root)]) }), '');

  const asked: Record<string, unknown>[] = [];
  const search = new PanelNoteSearch({ panelWatching: () => true, graph: () => 'AI Sandbox' });
  const emit = (_type: string, data: Record<string, unknown>) => {
    asked.push(data);
    search.complete(String(data.id), { refs: [] });
  };
  const apps = { chatId: APPS_CHAT_ID, emit, app: true } as NonNullable<Parameters<typeof searchKnowledgeTool>[2]>;
  await searchKnowledgeTool(search, sources().notes, apps).run({ query: 'tea' }, app as ToolContext);
  assert.equal(asked[0]?.pastChats, true);
  assert.equal((asked[0]?.projectChats as string[]).length, 601, 'every chat of the project is searched');
});

test('@ai and jobs find past chats unless the user switched that off', async () => {
  const reader: NoteRecipient = { locality: 'cloud', chatId: 'asking', isPanelChat: false };
  const textFor = async (readsChats: boolean | undefined) =>
    (await sources().notes.render(refsTo(TEA.root), { ...reader, readsChats })).text;
  assert.match(await textFor(true), /green tea/u);
  assert.equal(await textFor(false), '');
  assert.equal(await textFor(undefined), '', 'without a switch that says so');
});

test('a search of one project finds only the chats of that project', async () => {
  const refs = refsTo(TEA.root, TEA.question, TEA.answer);
  const textFor = async (project: ProjectAccess, more: Partial<NoteRecipient> = {}) =>
    (await sources().notes.render(refs, { ...PANEL_CHAT, ...more, project })).text;
  assert.match(await textFor(projectWith([TEA.root])), /green tea[^]*tea bitter[^]*too hot/u);
  assert.equal(await textFor(projectWith([ASKING.root])), '', 'the chat belongs to another project');
  assert.equal(await textFor(projectWith([])), '');
  assert.equal(await textFor(projectWith([TEA.root], true)), '', 'a connection that is limited to the project');
  assert.equal(await textFor(projectWith([TEA.root]), { isPanelChat: false }), '', '@ai or a job');
  assert.equal(await textFor(projectWith([TEA.root]), { client: 'claude-code' }), '');
});

test('nobody but a panel chat finds past chats, and not in a project whose chats are unknown', async () => {
  const others: Record<string, NoteRecipient> = {
    'a connected app': { ...PANEL_CHAT, client: 'claude-desktop' },
    '@ai or a job': { ...PANEL_CHAT, isPanelChat: false },
    'an automatic search': { locality: 'cloud' },
    'a search in a project': { ...PANEL_CHAT, project: projectWith() },
    'another chat without saved chats': { ...PANEL_CHAT, chatId: 'other' },
  };

  for (const [who, recipient] of Object.entries(others)) {
    const { text } = await sources().notes.render(refsTo(TEA.root, TEA.summary, TEA.answer), recipient);
    assert.equal(text, '', who);
  }
});

test('past chats follow the privacy rules of the model that reads them', async () => {
  const hidden = { tags: [PRIVATE_TAG] };
  const refs = refsTo(TEA.root, TEA.answer);
  const page = sources({ [PAGE]: hidden });
  assert.equal((await page.notes.render(refs, PANEL_CHAT)).text, '');
  assert.match((await page.notes.render(refs, { ...PANEL_CHAT, locality: 'local' })).text, /green tea/u);

  const summary = await sources({ [TEA.summary]: hidden }).notes.render(refs, PANEL_CHAT);
  assert.match(summary.text, /How to brew green tea/u);
  assert.doesNotMatch(summary.text, /80 degrees/u);
});

test('a panel chat, its Kraken and its planner ask the index for past chats, and a job without its switch does not', async () => {
  const asked: Record<string, unknown>[] = [];
  const search = new PanelNoteSearch({ panelWatching: () => true, graph: () => 'AI Sandbox' });
  const log = {
    append: (type: string, data: Record<string, unknown>) => {
      if (type !== 'notes.search') return;

      asked.push(data);
      search.complete(String(data.id), { refs: [] });
    },
  };
  const runner = new ToolRunner({
    tools: [searchKnowledgeTool(search, sources().notes)],
    audit: { record: async () => undefined },
    events: () => log,
  } as unknown as ConstructorParameters<typeof ToolRunner>[0]);
  const flagFor = async (mode?: ToolTurnMode) => {
    const caller = { locality: 'cloud' as const, chatId: 'asking', turnId: 't', ...(mode ? { mode } : {}) };
    await runner.call('search_knowledge', { query: 'tea' }, caller);
    return asked.at(-1)?.pastChats;
  };
  assert.equal(await flagFor(), true);
  assert.equal(asked.at(-1)?.askingChat, uuid(ASKING.root), 'so that its own messages take no place');
  for (const mode of ['kraken', 'plan', 'plan-only'] as const) assert.equal(await flagFor(mode), true, mode);
  assert.equal(await flagFor('job'), undefined);
  assert.equal(asked.at(-1)?.askingChat, undefined);
});

async function savedTea(t: TestContext) {
  const ollama = new FakeOllama();
  const w = await writeRuntime(await ollama.start(), undefined, { withMemory: true });
  t.after(async () => {
    await shutdown(w.rt.server);
    await ollama.stop();
  });
  const chatMemory = { cloud: true, local: true, model: null, limit: 2000 };
  await w.api('POST', '/v1/settings', { chatMemory });
  const { id } = (await w.api('POST', '/v1/chats', { title: 'Tea' })).json.chat as { id: string };
  const saved = { sentence: 'How to brew tea', summary: 'Use cooler water.', topics: [{ replace: [], text: 'Tea' }] };
  ollama.script = [{ content: 'OK' }, { content: JSON.stringify({ ...saved, suggestions: [] }) }];
  const turn = await w.rt.turns.start(id, {
    ...{ text: 'Why is it bitter?', providerId: 'ollama', model: 'gemma4:12b', effort: 'auto', contextUuids: [] },
  });
  await turn.done;
  return { id, w, ollama, memory: w.rt.chatMemory! };
}

test('a chat can be found once it is saved, by every other chat', async (t) => {
  const { id, memory } = await savedTea(t);
  assert.equal((await savedChatsByRoot(memory, 'other')).size, 0, 'not saved yet');
  await memory.tick(Date.now() + IDLE_MS + 1);
  const entry = memory.journal.state.entries[0]!;
  const found = await savedChatsByRoot(memory, 'other');
  assert.deepEqual([...found.keys()], [entry.root]);
  assert.equal(found.get(entry.root!)?.id, id);
  assert.equal(found.get(entry.root!)?.summary, entry.summary);
  assert.equal((await savedChatsByRoot(memory, id)).size, 0, 'a chat never finds itself');
  assert.equal(await ownSavedChat(memory, id), entry.root);
  assert.equal(await ownSavedChat(memory, 'other'), undefined);
});

test('a model in a new chat reads the saved chat that the index found', async (t) => {
  const { w, ollama, memory, id } = await savedTea(t);
  await memory.tick(Date.now() + IDLE_MS + 1);
  const { root } = memory.journal.state.entries[0]!;
  // The plugin's part: it follows the Connected apps channel and answers with ids.
  t.after(w.rt.approvals.uiAttach(APPS_CHAT_ID));
  t.after(
    w.rt.turns.eventLog(APPS_CHAT_ID).subscribe((event) => {
      if (event.type !== 'notes.search') return;

      assert.equal(event.data.pastChats, true);
      void w.api('POST', `/v1/note-search/${event.data.id}`, { ok: true, refs: [{ uuid: root, ordinal: 0 }] });
    }),
  );
  const other = (await w.api('POST', '/v1/chats', { title: 'Later' })).json.chat as { id: string };
  ollama.script = [
    ...ollama.chats.map(() => ({ content: '' })),
    { toolCalls: [{ name: 'search_knowledge', arguments: { query: 'bitter tea' } }] },
    { content: 'Cooler water.' },
  ];
  const turn = await w.rt.turns.start(other.id, {
    ...{ text: 'My tea again', providerId: 'ollama', model: 'gemma4:12b', effort: 'auto', contextUuids: [] },
  });
  await turn.done;
  const result = JSON.stringify(
    ollama.chats.at(-1).messages.filter((message: { role: string }) => message.role === 'tool'),
  );
  assert.match(result, /Use cooler water\./u);
  assert.ok(result.includes(id), 'with the id for read_past_chats');
});

test('search_blocks finds a message of a past chat, and its id opens the chat there', async (t) => {
  const { w, ollama, memory } = await savedTea(t);
  await memory.tick(Date.now() + IDLE_MS + 1);
  const { blocks } = memory.journal.state.entries[0]!;
  const day = formatDate(Date.now());
  const other = (await w.api('POST', '/v1/chats', { title: 'Later' })).json.chat as { id: string };
  ollama.script = [
    ...ollama.chats.map(() => ({ content: '' })),
    { toolCalls: [{ name: 'search_blocks', arguments: { query: 'bitter' } }] },
    { toolCalls: [{ name: 'search_blocks', arguments: { query: day } }] },
    { toolCalls: [{ name: 'read_past_chats', arguments: { ids: [blocks[1]], full: true } }] },
    { content: 'Cooler water.' },
  ];
  const turn = await w.rt.turns.start(other.id, {
    ...{ text: 'My tea again', providerId: 'ollama', model: 'gemma4:12b', effort: 'auto', contextUuids: [] },
  });
  await turn.done;
  const [byWord, byDay, read] = (ollama.chats.at(-1).messages as { role: string; content: string }[])
    .filter(({ role }) => role === 'tool')
    .map(({ content }) => content);
  assert.match(byWord!, /AI chats memory › How to brew tea › .*You: Why is it bitter\?/u);
  assert.ok(byWord!.includes(blocks[0]!), 'with the id of the message');
  assert.match(byDay!, /AI chats memory › How to brew tea › Full chat/u);
  assert.match(read!, /You: Why is it bitter\?\n.*OK/u, 'the answer comes with the question before it');
});

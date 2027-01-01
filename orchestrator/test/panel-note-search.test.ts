import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GraphReader } from '../src/graph/graph-reader/index.ts';
import { HttpError } from '../src/http/http-error.ts';
import { parseFoundNotes } from '../src/http/chat-request-parsers.ts';
import { Policy } from '../src/policy/privacy-policy/index.ts';
import { NoteSources } from '../src/rag/note-sources.ts';
import type { NoteSourcesOptions } from '../src/rag/note-sources.ts';
import { PanelNoteSearch, searchKnowledgeTool } from '../src/rag/panel-note-search.ts';
import type { ToolContext } from '../src/tools/tool-contracts/index.ts';
import { FakeLogseq, sampleEntities } from './fixtures/fake-graph.ts';
import type { FakeOptions } from './fixtures/fake-graph.ts';

// Blocks on the sample page "AI Test".
const APPLES = 'a558ac4e-ae05-43f3-af22-f167c5f56975';
const SECRET = 'ef13d15c-eb66-4eb1-ab54-edbae48baa8e';
const LOCAL_ONLY = '44402c58-25a1-4806-9f1f-f4771a8e2d63';
const MISSING = '00000000-0000-4000-8000-00000000ffff';

function sources(): NoteSources {
  const graph = new FakeLogseq();
  return new NoteSources({
    reader: new GraphReader({ run: graph.run, graph: 'AI Sandbox' }),
    policy: new Policy({ deny: [], allow: [] }),
    ensureGraph: async () => undefined,
  });
}

test("found notes are read again in the reading model's privacy view", async () => {
  const refs = [APPLES, SECRET, LOCAL_ONLY, MISSING].map((uuid) => ({ uuid, ordinal: 0 }));
  const cloud = await sources().render(refs, { locality: 'cloud' });
  assert.match(cloud.text, /Apples are red/);
  assert.match(cloud.text, /A child block about apples/, 'its direct child comes along');
  assert.doesNotMatch(
    cloud.text,
    /This one is secret|Local only note/,
    'a cloud model never gets #private or local-only notes, whatever the panel sent',
  );
  assert.deepEqual(
    cloud.sources.map((source) => source.uuid),
    [APPLES],
  );

  const local = await sources().render(refs, { locality: 'local' });
  assert.match(local.text, /This one is secret/);
  assert.match(local.text, /Local only note/);
  assert.equal(local.sources.length, 3, 'a deleted block is skipped');
  assert.match(local.text, /^\[1\]/m);
  assert.match(local.text, /^\[3\]/m, 'sources are numbered in order');
});

const uuid = (id: number) => `10000000-0000-4000-8000-${String(id).padStart(12, '0')}`;

test('unlimited search reads past the first batch and respects the tool text budget', async () => {
  const refs = Array.from({ length: 350 }, (_, i) => ({ uuid: uuid(i), ordinal: 0 }));
  refs.push({ uuid: APPLES, ordinal: 0 });
  const searchLimits = { notes: 6, pictures: 0, chatAnswers: 0, wordResults: 50, hybridWords: 0, hybridVectors: 0 };
  const opts = { locality: 'local' as const, searchLimits };
  assert.match((await sources().render(refs, opts)).text, /Apples are red/);
  assert.equal((await sources().render(refs, { ...opts, toolChars: 20 })).text, '');
});

/** A page "Home" with "Kettle" on it, and these lines under "Kettle". The ids count from 9002 up. */
function kettle(lines: Partial<NonNullable<FakeOptions['entities']>[number]>[]) {
  const row = (id: number, title: string, parent: number) => ({
    ...{ id, uuid: uuid(id), title, page: 9000, parent, order: String(id) },
  });
  const graph = new FakeLogseq({
    entities: [
      ...sampleEntities(),
      { id: 9000, uuid: uuid(9000), title: 'Home', name: 'home' },
      row(9001, 'Kettle', 9000),
      ...lines.map((line, index) => ({ ...row(9002 + index, `Line ${index + 1}`, 9001), ...line })),
    ],
  });
  return (options: Partial<NoteSourcesOptions> = {}) =>
    new NoteSources({
      reader: new GraphReader({ run: graph.run, graph: 'AI Sandbox' }),
      policy: new Policy({ deny: [], allow: [] }),
      ensureGraph: async () => undefined,
      ...options,
    });
}

const refsTo = (...ids: number[]) => ids.map((id) => ({ uuid: uuid(id), ordinal: 0 }));

test('a found block shows two neighbours on each side and names the parent', async () => {
  const notes = await kettle(Array.from({ length: 7 }, () => ({})))().render(refsTo(9005), { locality: 'cloud' });
  const shown = [...notes.text.matchAll(/^- (before|after): (.+)$/gmu)].map(([, side, text]) => `${side} ${text}`);
  assert.deepEqual(shown, ['before Line 2', 'before Line 3', 'after Line 5', 'after Line 6']);
  assert.ok(notes.text.includes(`get_block [id:${uuid(9001)}]`));
  assert.deepEqual(notes.sentUuidsBySource, [[9005, 9003, 9004, 9006, 9007].map(uuid)]);
});

test('under a page the neighbours point to get_page, and an only child has none', async () => {
  const sourcesOf = kettle([{}, { parent: 9000 }]);
  const top = await sourcesOf().render(refsTo(9003), { locality: 'cloud' });
  assert.match(top.text, /- before: Kettle\nIf more .* get_page "Home"/u);
  const only = await sourcesOf().render(refsTo(9002), { locality: 'cloud' });
  assert.doesNotMatch(only.text, /Next to it/u);
});

test('neighbours are only what the reader may see', async () => {
  const PRIVATE_TAG = 195;
  const sourcesOf = kettle([
    { title: 'Visible far line' },
    { title: 'HiddenCanary', tags: [PRIVATE_TAG] },
    { title: 'Near [[SecretCanary]]', refs: [9100] },
    {},
    { title: 'Also HiddenCanary', tags: [PRIVATE_TAG] },
    { id: 9100, uuid: uuid(9100), title: 'SecretCanary', name: 'secretcanary', tags: [PRIVATE_TAG] },
  ]);
  const cloud = await sourcesOf().render(refsTo(9005), { locality: 'cloud' });
  assert.match(cloud.text, /before: Visible far line\n- before: Near /u, 'a hidden line is skipped, not counted');
  assert.doesNotMatch(cloud.text, /Canary/u);
  assert.ok(!cloud.sentUuids.includes(uuid(9003)));
  const local = await sourcesOf().render(refsTo(9005), { locality: 'local' });
  assert.match(local.text, /before: HiddenCanary/u);
});

test('no line is shown twice, and neighbours never push out a found note', async () => {
  const long = { title: 'water '.repeat(50).trim() };
  const sourcesOf = kettle([{}, long, long, {}]);
  const pair = await sourcesOf().render(refsTo(9003, 9004), { locality: 'cloud' });
  assert.equal(pair.text.match(/(before|after): /gu)?.length, 2, 'lines 1 and 4, once each');
  const withParent = await sourcesOf().render(refsTo(9001, 9003), { locality: 'cloud' });
  assert.doesNotMatch(withParent.text, /(before|after): Line/u, 'the parent already shows its children');

  const bare = pair.text.replace(/\n\nNext to it[^]*?get_block [^\n]*/gu, '');
  const tight = await sourcesOf({ maxCharacters: bare.length + 10 }).render(refsTo(9003, 9004), { locality: 'cloud' });
  assert.equal(tight.text, bare);
});

function context(patch: Partial<ToolContext> = {}): {
  ctx: ToolContext;
  events: { type: string; data: Record<string, unknown> }[];
} {
  const events: { type: string; data: Record<string, unknown> }[] = [];
  return {
    events,
    ctx: {
      locality: 'cloud',
      chatId: 'chat-1',
      turnId: 'turn-1',
      emit: (type, data) => void events.push({ type, data }),
      ...patch,
    },
  };
}

test("the chat's own numbers go to the panel with the search, and past AI answers are held to them", async () => {
  const search = new PanelNoteSearch({ panelWatching: () => true, graph: () => 'AI Sandbox' });
  const searchLimits = {
    notes: 3,
    pictures: 0,
    chatAnswers: 0,
    wordResults: 50,
    hybridWords: 7,
    hybridVectors: 4,
    gemmaCutoff: 0.81,
    bm25Cutoff: 0,
    rrfLimit: 45,
    rrf: false,
  };
  const { ctx, events } = context({ searchLimits });
  const running = searchKnowledgeTool(search, sources()).run({ query: 'apples' }, ctx);
  await new Promise((resolve) => setImmediate(resolve));
  const data = events[0]?.data;
  assert.deepEqual(
    [data?.notes, data?.pictures, data?.hybridWords, data?.hybridVectors, data?.rrf, data?.rrfLimit],
    [3, 0, 7, 4, false, 45],
  );
  assert.deepEqual([data?.gemmaCutoff, data?.bm25Cutoff], [0.81, 0]);
  search.complete(String(events[0]?.data.id), { refs: [{ uuid: SECRET, ordinal: 0 }] });
  assert.doesNotMatch((await running).text, /This one is secret/, 'a larger number never widens what is shown');
});

test('search_knowledge asks the panel showing the chat, then reads what it found', async () => {
  const search = new PanelNoteSearch({ panelWatching: (chatId) => chatId === 'chat-1', graph: () => 'AI Sandbox' });
  const tool = searchKnowledgeTool(search, sources());
  assert.equal(tool.chatOnly, true, '@ai turns have no panel to ask');
  assert.equal(tool.apps, undefined, 'without the Connected apps channel, apps are not offered it');
  const { ctx, events } = context();
  const running = tool.run({ query: 'apples' }, ctx);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(events.length, 1);
  assert.equal(events[0]?.type, 'notes.search');
  assert.deepEqual(
    { ...events[0]?.data, id: 'x' },
    { id: 'x', query: 'apples', locality: 'cloud', graph: 'AI Sandbox' },
  );
  assert.ok(
    search.complete(String(events[0]?.data.id), {
      refs: [
        { uuid: SECRET, ordinal: 0 },
        { uuid: APPLES, ordinal: 0 },
      ],
    }),
  );
  const output = await running;
  assert.match(output.text, /Apples are red/);
  assert.doesNotMatch(output.text, /This one is secret/, 'the panel cannot widen what a cloud model reads');
  assert.ok(output.sentUuids.includes(APPLES));
  assert.equal(search.complete(String(events[0]?.data.id), { refs: [] }), false, 'an answer counts once');
});

test("search_knowledge fails fast without a panel, and reports the panel's own errors and silence", async () => {
  const quiet = new PanelNoteSearch({ panelWatching: () => false, graph: () => 'AI Sandbox' });
  const none = context();
  await assert.rejects(
    searchKnowledgeTool(quiet, sources()).run({ query: 'apples' }, none.ctx),
    /no panel is showing this chat/,
  );
  assert.equal(none.events.length, 0, 'nothing is asked when nobody can answer');

  const search = new PanelNoteSearch({ panelWatching: () => true, graph: () => 'AI Sandbox', timeoutMs: 30 });
  const failing = context();
  const refused = searchKnowledgeTool(search, sources()).run({ query: 'apples' }, failing.ctx);
  await new Promise((resolve) => setImmediate(resolve));
  search.complete(String(failing.events[0]?.data.id), { error: 'Build the note index in Settings first.' });
  await assert.rejects(refused, /Build the note index/);

  await assert.rejects(
    searchKnowledgeTool(search, sources()).run({ query: 'apples' }, context().ctx),
    /did not answer in time/,
  );
  await assert.rejects(
    searchKnowledgeTool(search, sources()).run({ query: 'apples' }, context({ client: 'claude-desktop' }).ctx),
    /only in Logseq AI panel chats and connected apps/,
  );
});

test('a connected app searches through the Connected apps channel, read in the cloud view', async () => {
  const APPS = '00000000-0000-4000-8000-0000000000a1';
  const appEvents: { type: string; data: Record<string, unknown> }[] = [];
  const channel = {
    chatId: APPS,
    emit: (type: string, data: Record<string, unknown>) => void appEvents.push({ type, data }),
    app: true,
  };
  const search = new PanelNoteSearch({ panelWatching: (chatId) => chatId === APPS, graph: () => 'AI Sandbox' });
  const tool = searchKnowledgeTool(search, sources(), channel);
  assert.equal(tool.apps, true);
  // An app's call has no emit of its own: the tool uses the channel, never the chat's stream.
  const { ctx, events } = context({ client: 'claude-desktop', chatId: APPS, emit: undefined });
  const running = tool.run({ query: 'apples' }, ctx);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(events.length, 0);
  assert.equal(appEvents[0]?.type, 'notes.search');
  assert.equal(appEvents[0]?.data.locality, 'cloud');
  search.complete(String(appEvents[0]?.data.id), {
    refs: [
      { uuid: SECRET, ordinal: 0 },
      { uuid: APPLES, ordinal: 0 },
    ],
  });
  const output = await running;
  assert.match(output.text, /Apples are red/);
  assert.doesNotMatch(output.text, /This one is secret/, 'the app gets the cloud view');

  const closed = new PanelNoteSearch({ panelWatching: () => false, graph: () => 'AI Sandbox' });
  await assert.rejects(
    searchKnowledgeTool(closed, sources(), channel).run({ query: 'apples' }, ctx),
    /needs Logseq open with the Logseq AI plugin/,
  );
});

test('what the panel found for @ai notes is ids only, for the notes in that event', () => {
  const note = '00000000-0000-4000-8000-0000000000a1';
  const other = '00000000-0000-4000-8000-0000000000b2';
  const found = parseFoundNotes(
    { [note.toUpperCase()]: [{ uuid: APPLES, ordinal: 1 }], [other]: [{ uuid: APPLES, ordinal: 0 }] },
    [note],
  );
  assert.deepEqual(
    [...found.entries()],
    [[note, [{ uuid: APPLES, ordinal: 1 }]]],
    'a note not in this event is ignored',
  );
  assert.equal(parseFoundNotes(undefined, [note]).size, 0);
  for (const bad of [
    'text',
    [note],
    { 'not-a-uuid': [] },
    { [note]: [{ uuid: APPLES, text: 'note text is never accepted' }] },
  ]) {
    assert.throws(() => parseFoundNotes(bad, [note]), HttpError);
  }
});

test("a chat's search and the app's automatic matches go to the plugin on the Connected apps channel", async () => {
  const APPS = '00000000-0000-4000-8000-0000000000a1';
  const appEvents: { type: string; data: Record<string, unknown> }[] = [];
  const apps = {
    chatId: APPS,
    emit: (type: string, data: Record<string, unknown>) => void appEvents.push({ type, data }),
    app: true,
  };
  const search = new PanelNoteSearch({ panelWatching: (chatId) => chatId === APPS, graph: () => 'AI Sandbox', apps });
  // The chat may be shown only in the Logseq AI app, which has no index: the plugin answers.
  const { ctx, events } = context();
  const running = searchKnowledgeTool(search, sources(), apps).run({ query: 'apples' }, ctx);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(events.length, 0, "nothing goes on the chat's own stream");
  assert.equal(appEvents[0]?.data.purpose, undefined, 'a model call is a requested search');
  search.complete(String(appEvents[0]?.data.id), { refs: [{ uuid: APPLES, ordinal: 0 }] });
  assert.match((await running).text, /Apples are red/);

  const found = search.searchInLogseq({ query: 'apples', locality: 'local', purpose: 'automatic' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(appEvents[1]?.data.purpose, 'automatic');
  search.complete(String(appEvents[1]?.data.id), { refs: [{ uuid: SECRET, ordinal: 0 }] });
  assert.deepEqual(await found, [{ uuid: SECRET, ordinal: 0 }], 'refs only: the turn reads them later');

  const closed = new PanelNoteSearch({ panelWatching: () => false, graph: () => 'AI Sandbox', apps });
  await assert.rejects(closed.searchInLogseq({ query: 'apples', locality: 'cloud' }), /needs Logseq open/);
});

test('search_knowledge does not distinguish withheld results from an empty index match', async () => {
  const search = new PanelNoteSearch({ panelWatching: () => true, graph: () => 'AI Sandbox' });
  const tool = searchKnowledgeTool(search, sources());
  const ask = async (uuids: string[]) => {
    const { ctx, events } = context();
    const pending = tool.run({ query: 'apples' }, ctx);
    await new Promise((resolve) => setImmediate(resolve));
    search.complete(String(events[0]?.data.id), { refs: uuids.map((uuid) => ({ uuid, ordinal: 0 })) });
    return pending;
  };
  assert.deepEqual(await ask([SECRET, LOCAL_ONLY]), await ask([]));
});

test('a found picture is marked, and a private one never reaches a cloud model', async () => {
  const PRIVATE_TAG = 195;
  const found = kettle([
    { title: 'IMG_1', asset: 'png' },
    { title: 'IMG_2' },
    { title: 'IMG_3', asset: 'png', tags: [PRIVATE_TAG] },
  ]);
  const refs = [9002, 9003, 9004].map((id) => ({ uuid: uuid(id), ordinal: 0 }));
  const cloud = await found().render(refs, { locality: 'cloud' });
  assert.match(cloud.text, new RegExp(`IMG_1 \\(picture\\) \\[id:${uuid(9002)}\\]`));
  assert.doesNotMatch(cloud.text, /IMG_2 \(picture\)|IMG_3/);
  assert.ok(!cloud.text.includes(uuid(9004)), 'without its id a model cannot show it either');
  assert.match((await found().render(refs, { locality: 'local' })).text, /IMG_3 \(picture\)/);
});

test('review counts visible sources once and preserves only selected original citations', async () => {
  const notes = kettle([{}, {}, {}])();
  const refs = [...refsTo(9002, 9003, 9003, 9004), { uuid: SECRET, ordinal: 0 }];
  const found = await notes.render(
    refs,
    { locality: 'cloud' },
    {
      query: 'line',
      review: async (input) => {
        assert.equal(input.sources.length, 3);
        assert.doesNotMatch(JSON.stringify(input.sources), /This one is secret/u);
        return new Set([3, 2]);
      },
    },
  );
  assert.deepEqual(
    found.sources.map((s) => s.uuid),
    [uuid(9003), uuid(9004)],
  );
  assert.ok(!found.sentUuids.includes(uuid(9002)));
  assert.match(found.text, /^\[1\].*Line 2.*\[2\].*Line 3/su);
  assert.doesNotMatch(found.text, /Line 1/u);
});

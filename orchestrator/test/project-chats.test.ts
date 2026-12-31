import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { findProject, openProjectTool } from '../../core/src/projects/open-project.ts';
import { scopedQuestion } from '../../core/src/tools/search-scope.ts';
import { ChatProjects } from '../src/chats/turn-runner/chat-project.ts';
import { shutdown } from '../src/http/orchestrator-http-server/index.ts';
import { parseRecords } from '../src/memory/chat-memory/project-suggestions.ts';
import { IDLE_MS } from '../src/memory/chat-memory/state.ts';
import { projectChatsTool, savedChatOwners } from '../src/memory/past-chats-tools.ts';
import type { ToolContext } from '../src/tools/tool-contracts/index.ts';
import { FakeOllama } from './fixtures/fake-ollama.ts';
import { DECISIONS, GARDEN, CAR, LIST, uuid } from './fixtures/project-graph.ts';
import { writeRuntime } from './fixtures/worker-runtime.ts';

const SENTENCE = 'A chat about peat';
const said = 'We decided: no peat. Use red for this draft.';
const record = { kind: 'decision', text: 'No peat in any bed', why: 'bogs', quote: 'We decided: no peat.' };
const reply = {
  ...{ sentence: SENTENCE, summary: 'Peat was ruled out.', topics: [], suggestions: [] },
  records: [record],
};
const NOTHING_BLOCKED = (): boolean => false;

/** A chat of "Garden" with a local model that has ended and was saved. */
async function savedChat(
  t: TestContext,
  { project = uuid(GARDEN) as string | null, bannedWords = [] as string[] } = {},
) {
  const ollama = new FakeOllama();
  const w = await writeRuntime(await ollama.start(), undefined, { withMemory: true });
  t.after(async () => {
    await shutdown(w.rt.server);
    await ollama.stop();
  });
  const put = (id: number, title: string, place: Record<string, unknown>): void => {
    w.logseq.byId.set(id, { id, uuid: uuid(id), title, ...place } as never);
  };
  put(LIST, 'AI Projects', { name: 'ai projects' });
  put(GARDEN, 'Garden', { name: 'garden' });
  put(CAR, 'Car', { name: 'car' });
  put(601, `[[${uuid(GARDEN)}]]`, { page: LIST, parent: LIST, order: 'a0', refs: [GARDEN] });
  put(602, `[[${uuid(CAR)}]]`, { page: LIST, parent: LIST, order: 'a1', refs: [CAR] });
  put(DECISIONS, 'Decisions', { page: GARDEN, parent: GARDEN, order: 'a0' });

  const memory = w.rt.chatMemory!;
  await w.api('POST', '/v1/settings', { bannedWords });
  await w.api('POST', '/v1/settings', { chatMemory: { cloud: true, local: true, model: null, limit: 2000 } });
  const { id } = (await w.api('POST', '/v1/chats', { title: 'Peat' })).json.chat;
  ollama.script = [{ content: 'OK' }, { content: JSON.stringify(reply) }];
  const turn = await w.rt.turns.start(id, {
    ...{ text: said, providerId: 'ollama', model: 'gemma4:12b', effort: 'auto', contextUuids: [] },
    ...(project ? { project } : {}),
  });
  await turn.done;
  await memory.tick(Date.now() + IDLE_MS + 5);
  const under = (parent: number): string[] =>
    [...w.logseq.byId.values()].filter((block) => block.parent === parent).map(({ title }) => title);
  const heading = (): number | undefined =>
    [...w.logseq.byId.values()].find(({ title }) => title === 'AI conversations')?.id;
  return { ...w, memory, id: id as string, under, heading, ollama };
}

test('a saved chat gets one line on its project page, and the line goes with the chat', async (t) => {
  const { memory, under, heading, rt, id } = await savedChat(t);
  const entry = memory.journal.state.entries[0];
  assert.equal(entry?.project, uuid(GARDEN));
  const lines = under(heading() as number);
  assert.equal(lines.length, 1);
  assert.match(lines[0] ?? '', new RegExp(`^\\[\\[${entry?.root}\\]\\] · \\d{4}-`));

  await rt.store.remove(id);
  await memory.tick();
  assert.deepEqual(under(heading() as number), []);
});

test('a decision from the chat is suggested for the project and lands on its page, marked local', async (t) => {
  const { memory, under, api, logseq, ollama } = await savedChat(t);
  assert.match(JSON.stringify(ollama.chats.at(-1)), /\\"project\\":\\"Garden\\"/);
  const [card] = (await api('GET', '/v1/memory-suggestions')).json.cards;
  assert.deepEqual([card.home, card.topic, card.after, card.why], ['Garden', 'Decision', record.text, 'bogs']);
  assert.equal((await api('POST', `/v1/memory-suggestions/${card.id}`, { decision: 'apply' })).status, 200);
  assert.deepEqual(under(DECISIONS), [record.text]);
  const block = [...logseq.byId.values()].find(({ title }) => title === record.text);
  assert.match(JSON.stringify(block), /ai-access/);
  const write = logseq.writes.map((call) => JSON.stringify(call)).find((call) => call.includes('blocks-file'));
  assert.match(write ?? '', /ai-access/, 'marked by the same command that writes it');
  assert.equal((await memory.cards()).length, 0);
});

test('a project name with a banned word does not reach the model that sums up the chat', async (t) => {
  const { ollama, memory } = await savedChat(t, { bannedWords: ['Garden'] });
  assert.equal(ollama.chats.length, 2, 'the chat was still summed up');
  assert.equal(memory.journal.state.entries[0]?.project, uuid(GARDEN));
  const asked = JSON.stringify(ollama.chats.at(-1));
  assert.match(asked, /\\"project\\":\\"the project of this chat\\"/);
  assert.doesNotMatch(asked, /garden/i);
});

test('forgetting removes the note and its suggestions, lists the copies, and leaves those not chosen', async (t) => {
  const { memory, api, id, logseq, rt } = await savedChat(t);
  const words = 'No peat in any bed';
  logseq.byId.set(900, {
    id: 900,
    uuid: uuid(900),
    title: words,
    page: GARDEN,
    parent: DECISIONS,
    order: 'a1',
  } as never);
  logseq.byId.set(901, { id: 901, uuid: uuid(901), title: 'Why', page: GARDEN, parent: 900, order: 'a0' } as never);
  await rt.store.update(id, { aiCreated: [uuid(900)] });
  const path = `/v1/forget/${uuid(900)}`;
  const { json } = await api('GET', path);
  assert.deepEqual([json.text, json.children, json.suggestions], [words, 1, 1]);
  assert.deepEqual(json.copies, [{ id: `chat:${id}`, kind: 'chat', title: 'Peat' }]);
  assert.equal((await memory.cards()).length, 1, 'looking changes nothing');

  assert.equal((await api('POST', path, { copies: [] })).status, 200);
  assert.equal(logseq.byId.has(900), false);
  assert.equal((await memory.cards()).length, 0);
  assert.ok(await rt.store.get(id), 'the chat was not chosen, so it stays');
  assert.equal((await api('GET', path)).status, 404);
});

test('forgetting with the chat chosen deletes it, also the saved copy in the graph', async (t) => {
  const { memory, api, id, logseq, rt } = await savedChat(t);
  const text = 'We decided: no peat. Use red for this draft.';
  logseq.byId.set(900, {
    id: 900,
    uuid: uuid(900),
    title: text,
    page: GARDEN,
    parent: DECISIONS,
    order: 'a1',
  } as never);
  assert.equal((await api('POST', `/v1/forget/${uuid(900)}`, { copies: [`chat:${id}`] })).status, 200);
  assert.equal(await rt.store.get(id), null);
  await memory.tick();
  assert.ok(![...logseq.byId.values()].some(({ title }) => title.includes('no peat')));
});

test('without a project nothing is suggested for one', async (t) => {
  const { memory, heading } = await savedChat(t, { project: null });
  assert.equal((await memory.cards()).length, 0);
  assert.equal(heading(), undefined);
});

test('only what the user said counts, and a wish for one draft has no words to quote for a decision', () => {
  const data = [
    { role: 'user', text: said },
    { role: 'assistant', text: 'You should use clay.' },
  ];
  const parse = (item: Record<string, unknown>) => parseRecords([{ ...record, ...item }], data, NOTHING_BLOCKED);
  assert.equal(parse({}).length, 1);
  assert.equal(parse({ quote: 'You should use clay.' }).length, 0);
  assert.equal(parse({ quote: '' }).length, 0);
  assert.equal(parse({ kind: 'instruction' }).length, 0);
  assert.equal(parse({ text: 'one\ntwo' }).length, 0);
  assert.equal(parseRecords([record], data, (text) => text.includes('peat')).length, 0);
});

test('a connected app reads the chats of one project, only while the user allows it, and never their titles elsewhere', async (t) => {
  const { memory, id, rt } = await savedChat(t);
  const { reader, policy } = memory.options.dependencies;
  const dependencies = { reader, policy, ensureGraph: async () => {} };
  let isAllowed = true;
  const tool = projectChatsTool(memory, {
    scopeOf: async () => (isAllowed ? 'project' : 'none'),
    find: (name, context) => findProject(dependencies, name, context),
  });
  const context: ToolContext = { locality: 'cloud', client: 'claude-code', homeProject: uuid(GARDEN) };
  const read = async (args: Record<string, unknown>, more: Partial<ToolContext> = {}): Promise<string> =>
    tool.run(args, { ...context, ...more }).then(({ text }) => text, String);
  assert.match(await read({}), /A chat about peat/);
  assert.match(await read({ ids: [id] }), /Peat was ruled out/);
  assert.match(await read({ ids: [id], full: true }), /We decided/);
  assert.doesNotMatch(await read({ project: 'Car' }), /peat/i);
  assert.doesNotMatch(await read({ project: 'Car', ids: [id], full: true }), /peat/i);
  assert.match(await read({ project: 'AI chats memory' }), /no such project/);
  assert.match(await read({}, { homeProject: undefined }), /Name the project/);

  const brief = await openProjectTool(dependencies).run({}, context);
  assert.doesNotMatch(brief.text, /A chat about peat/, 'its line on the project page does not tell either');
  isAllowed = false;
  assert.match(await read({}), /keeps the saved chats/);

  isAllowed = true;
  const nothing = { ownChats: async () => new Set<string>() };
  assert.doesNotMatch(await read({ project: 'Garden', ids: [id], full: true }, nothing), /peat|decided/i);
  assert.doesNotMatch(await read({}, nothing), /peat/i, 'a name opens no more than the user picked');
  await rt.store.update(id, { project: uuid(CAR) });
  assert.doesNotMatch(await read({}), /peat/i, 'a chat that moved is not read any more');
});

test('the chats of a project are those that belong to it now, with the ones of its sub-projects', async (t) => {
  const { memory, id, rt, logseq } = await savedChat(t);
  const { reader, policy } = memory.options.dependencies;
  const rootsOf = async (project: number): Promise<string[]> => {
    // A new one for each look: members are kept for some seconds.
    const projects = new ChatProjects({
      graph: { reader, policy, ensureGraph: async () => {} },
      audit: { record: async () => {} },
      savedChats: { owners: () => savedChatOwners(memory) },
    });
    return [...((await projects.access(uuid(project), 'cloud')?.chats?.()) ?? [])];
  };
  const { root } = memory.journal.state.entries[0]!;
  assert.deepEqual(await rootsOf(GARDEN), [root]);
  assert.deepEqual(await rootsOf(CAR), []);

  const put = (blockId: number, title: string, place: Record<string, unknown>): void => {
    logseq.byId.set(blockId, { id: blockId, uuid: uuid(blockId), title, ...place } as never);
  };
  put(790, 'Sub-projects', { page: CAR, parent: CAR, order: 'd0' });
  put(791, `[[${uuid(GARDEN)}]]`, { page: CAR, parent: 790, order: 'a0', refs: [GARDEN] });
  assert.deepEqual(await rootsOf(CAR), [root], 'Garden is a sub-project of Car now');
  logseq.byId.delete(791);

  await rt.store.update(id, { project: uuid(CAR) });
  assert.deepEqual([await rootsOf(GARDEN), await rootsOf(CAR)], [[], [root]], 'a chat that moved');
});

/** What `search_blocks` tells a new chat that searches only this project. */
async function searchOnly(t: TestContext, project: number): Promise<string> {
  const { api, rt, ollama } = await savedChat(t);
  const { id } = (await api('POST', '/v1/chats', { title: 'Later' })).json.chat;
  ollama.script = [
    ...ollama.chats.map(() => ({ content: '' })),
    { toolCalls: [{ name: 'search_blocks', arguments: { query: 'draft' } }] },
    { content: 'Done.' },
  ];
  const text = scopedQuestion('What about the colour?', {
    ...{ source: 'all', date: 'created', from: '', to: '', project: uuid(project) },
  });
  const turn = await rt.turns.start(id, {
    ...{ text, providerId: 'ollama', model: 'gemma4:12b', effort: 'auto', contextUuids: [] },
  });
  await turn.done;
  const messages = ollama.chats.at(-1).messages as { role: string; content: string }[];
  return messages.find(({ role }) => role === 'tool')?.content ?? 'no result';
}

test('search_blocks in one project finds the messages of its chats and of no other project', async (t) => {
  assert.match(await searchOnly(t, GARDEN), /Use red for this draft/u);
  const other = await searchOnly(t, CAR);
  assert.match(other, /Only the notes of one project/u);
  assert.doesNotMatch(other, /peat|red for/iu);
});

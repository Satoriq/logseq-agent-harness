import {
  chatHistoryAccess,
  chatHistorySettings,
} from '../src/settings/plugin-settings-schema/chat-history-settings.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CHAT_PAGE,
  CHAT_TOPICS_HEADING,
  FULL_CHAT_HEADING,
  PAGES_WITHHELD_FROM_CHATS,
} from '../../core/src/contracts/chat-memory.ts';
import { MAX_FOUND_CHAT_ANSWERS, MAX_FOUND_NOTES } from '../../core/src/contracts/found-notes.ts';
import { PROJECTS_PAGE } from '../../core/src/contracts/projects.ts';
import type { GNode } from '../../core/src/graph/graph-entities.ts';
import type { RagChunk } from '../../core/src/rag/rag-chunker.ts';
import { Policy } from '../../core/src/policy/privacy-policy.ts';
import {
  chatAnswerContent,
  GEMMA_CHAT_ANSWERS_PROFILE,
  NativeRag,
  noteContent,
  NoteSearch,
} from '../src/engine/native-rag.ts';
import type { NativeRagOptions, PastChatParts } from '../src/engine/native-rag.ts';
import type { NativeRagSearchOptions } from '../src/engine/native-rag/index.ts';
import type { SdkGraphPort } from '../src/engine/sdk-graph/index.ts';
import { selectSources } from '../src/engine/native-rag/source-selection.ts';
import type { FileStorageLike } from '../src/engine/storage/index.ts';
import {
  pastChatPartsForSettings,
  pastChatSettings,
} from '../src/settings/plugin-settings-schema/past-chat-settings.ts';

const uuid = (id: number) => `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`;
const NOTES_PAGE = 1;
const PAGE = 2;
const TEA_NOTE = 10;
const PROJECT = 80;
const PROJECT_LIST = 81;
const PASTED_PARTS = Array.from({ length: 200 }, (_part, index) => `Pasted tea line ${index}.`);
const PASTED_TEXT = `${PASTED_PARTS.join(' ')} `;
/** Each chat has ten ids: its sentence, its summary, the heading over its messages, then the messages. */
const chatIds = (index: number) => {
  const root = 100 + index * 10;
  return { root, summary: root + 1, full: root + 2, question: root + 3, answer: root + 4 };
};

function node(fields: Partial<GNode> & { id: number }): GNode {
  return {
    ...{ uuid: uuid(fields.id), title: '', name: null, ident: null, pageId: null, parentId: null },
    ...{ order: String(fields.id), journalDay: null, status: null, tags: [], refs: [], props: new Map() },
    ...{ properties: [], createdAt: null, updatedAt: null, createdFromProperty: null, parent: null },
    ...fields,
  };
}

/** A page with a note about tea, and the page with the saved chats, all about tea. */
class ChatGraph {
  readonly nodes = new Map<number, GNode>();
  readonly pageReads: number[] = [];

  constructor(chats = 1) {
    this.#page(NOTES_PAGE, 'Kitchen');
    this.#page(PAGE, CHAT_PAGE);
    this.add(TEA_NOTE, NOTES_PAGE, 'Buy green tea.');
    this.add(50, PAGE, CHAT_TOPICS_HEADING);
    this.add(51, 50, 'Tea: topic canary');
    for (let index = 0; index < chats; index += 1) this.addChat(index);
  }

  /** "Garden", which "AI Projects" lists. It has no notes about tea. */
  addProject(): void {
    this.#page(PROJECT, 'Garden');
    this.#page(PROJECT_LIST, PROJECTS_PAGE);
    this.add(82, PROJECT_LIST, `[[${uuid(PROJECT)}]]`);
    const line = this.nodes.get(82)!;
    line.refs = [{ id: PROJECT, uuid: uuid(PROJECT), title: 'Garden', isPage: true } as GNode['refs'][number]];
  }

  #page(id: number, title: string): void {
    this.nodes.set(id, node({ id, title, name: title.toLowerCase() }));
  }

  add(id: number, parentId: number, title: string): void {
    const parent = this.nodes.get(parentId)!;
    this.nodes.set(id, node({ id, title, parentId, parent, pageId: parent.pageId ?? parent.id }));
  }

  addChat(index: number): void {
    const { root, summary, full, question, answer } = chatIds(index);
    this.add(root, PAGE, `Chat ${index} about tea`);
    this.add(summary, root, `Summary ${index}: brew tea at 80 degrees.`);
    this.add(full, root, `${FULL_CHAT_HEADING} (2026-12-20, opus)`);
    this.add(question, full, `You: why is my tea bitter, ${index}?`);
    this.add(answer, full, `Claude: hot water makes tea bitter, ${index}.`);
  }

  port(): SdkGraphPort {
    const all = () => [...this.nodes.values()];
    return {
      indexPageIdsComplete: async () => [NOTES_PAGE, PAGE],
      indexChangedPageIds: async () => [],
      pageByTitle: async (title: string) => all().find((each) => each.name === title.toLowerCase()) ?? null,
      pageBlocksWithChainsComplete: async (pageId: number) => {
        this.pageReads.push(pageId);
        return all().filter((each) => each.pageId === pageId);
      },
      byIds: async (ids: readonly number[]) => ids.flatMap((id) => this.nodes.get(id) ?? []),
      byUuids: async (uuids: readonly string[]) => all().filter((each) => uuids.includes(each.uuid ?? '')),
      blocksWithWords: async () => new Map(),
      backlinks: async () => [],
      childIds: async (ids: readonly number[]) =>
        all().flatMap(({ id, parentId }) => (ids.includes(parentId ?? -1) ? [id] : [])),
    } as unknown as SdkGraphPort;
  }
}

function memoryStorage(): FileStorageLike & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    getItem: async (key) => values.get(key),
    setItem: async (key, value) => void values.set(key, value),
    removeItem: async (key) => void values.delete(key),
    hasItem: async (key) => values.has(key),
    allKeys: async () => [...values.keys()],
  };
}

const locks = {
  locks: {
    request: async <T>(_name: string, _options: { mode: 'exclusive' }, operation: () => Promise<T>) => operation(),
  },
};

function setup({ chats = 1, parts = { questions: true, answers: true } as PastChatParts } = {}) {
  const graph = new ChatGraph(chats);
  const storage = memoryStorage();
  const embedded = { notes: [] as string[], answers: [] as string[] };
  const chosen = { ...parts };
  const shared: Omit<NativeRagOptions, 'embed'> = {
    ...{ graphName: 'DB graph', graph: graph.port(), policy: new Policy({ deny: [], allow: [] }), storage, locks },
    ...{ ensureGraph: async () => undefined, policyUpdatedAt: 1, bannedWords: async () => [] },
    withheldPages: PAGES_WITHHELD_FROM_CHATS,
  };
  // Tea is the only subject, so every indexed text fits a question about it.
  const embed = async (texts: readonly string[]) => texts.map((text) => (text.includes('tea') ? [1, 0] : [0, 1]));
  const embedInto = (texts: string[]) => async (added: readonly string[]) => {
    texts.push(...added);
    return embed(added);
  };
  const notes = new NativeRag({
    ...{ ...shared, embed, embedDocuments: embedInto(embedded.notes) },
    content: noteContent(shared.graph, () => chosen),
  });
  const chatAnswers = new NativeRag({
    ...{ ...shared, embed, embedDocuments: embedInto(embedded.answers) },
    profile: GEMMA_CHAT_ANSWERS_PROFILE,
    content: chatAnswerContent(shared.graph, () => chosen),
  });
  const search = new NoteSearch({ notes, chatAnswers, chatPage: async () => uuid(PAGE) });
  const forget = (): void => {
    embedded.notes.length = 0;
    embedded.answers.length = 0;
  };
  const found = async (options: NativeRagSearchOptions = { pastChats: true }) =>
    (await search.search('tea', { purpose: 'requested', ...options })).map((result) => result.uuid);
  return { graph, storage, embedded, forget, chosen, search, found };
}

const questionsOf = (index: number) => [uuid(chatIds(index).root), uuid(chatIds(index).question)];

test('summaries and questions go into the index of notes, answers into the other one', async () => {
  const { search, embedded, found } = setup();
  await search.rebuild();
  const notes = embedded.notes.join('\n');
  assert.equal(embedded.notes.length, 3, 'the note, the chat with its summary, and the question');
  assert.match(notes, /Buy green tea[^]*Chat 0 about tea[^]*Summary 0[^]*You: why is my tea bitter/u);
  assert.doesNotMatch(notes, /Claude:|topic canary/u);
  assert.equal(embedded.answers.length, 1);
  assert.match(embedded.answers[0] ?? '', /Block: Claude: hot water/u);

  const results = await found();
  assert.deepEqual(results.slice(0, 3).sort(), [uuid(TEA_NOTE), ...questionsOf(0)].sort());
  assert.deepEqual(results.slice(3), [uuid(chatIds(0).answer)], 'answers come after everything else');
});

test('questions share the places of the notes, and answers have their own', async () => {
  const { search, found } = setup({ chats: 20 });
  await search.rebuild();
  assert.equal((await found()).length, MAX_FOUND_NOTES + MAX_FOUND_NOTES + MAX_FOUND_CHAT_ANSWERS);
  assert.deepEqual(await found({}), [uuid(TEA_NOTE)], 'a search without past chats still finds its note');
});

test('a short message is not indexed, and a long one is indexed in full but found once', async () => {
  const { graph, search, found, embedded } = setup();
  const { full } = chatIds(0);
  graph.add(107, full, 'You: ok, go on');
  graph.add(108, full, `You: first tea words. ${PASTED_TEXT}Last tea words.`);
  await search.rebuild();
  const texts = embedded.notes.filter((text) => /You: (?:ok|first)|Pasted|Last tea/u.test(text));
  assert.match(texts.at(0) ?? '', /first tea words/u);
  assert.match(texts.at(-1) ?? '', /Last tea words/u);
  for (const part of PASTED_PARTS) assert.ok(texts.some((text) => text.includes(part)));
  assert.equal((await found()).filter((id) => id === uuid(108)).length, 1);
});

test('the chat that asks never finds itself', async () => {
  const { search, found } = setup({ chats: 2 });
  await search.rebuild();
  const results = await found({ pastChats: true, askingChat: uuid(chatIds(0).root) });
  assert.deepEqual(results.sort(), [uuid(TEA_NOTE), ...questionsOf(1), uuid(chatIds(1).answer)].sort());
});

test('with different pages preferred, each chat counts as a page of its own', () => {
  const chunk = (sourceUuid: string, itemId: number) =>
    ({ sourceUuid, itemId, pageId: PAGE, text: sourceUuid }) as unknown as RagChunk;
  const chunks = [chunk('first chat', 1), chunk('its question', 1), chunk('another one', 2)];
  const second = (itemPage?: number) => selectSources(chunks, 2, { diverse: true, itemPage })[1]?.sourceUuid;
  assert.equal(second(), 'its question');
  assert.equal(second(PAGE), 'another one');
});

test('only a search that asks for them gets past chats, and never one inside a project', async () => {
  const { search, found } = setup();
  await search.rebuild();
  assert.deepEqual(await found({}), [uuid(TEA_NOTE)]);
  assert.ok(!(await found({ pastChats: true, project: uuid(NOTES_PAGE) })).some((id) => id !== uuid(TEA_NOTE)));
  const { text } = await search.context('tea');
  assert.match(text, /Buy green tea/u);
  assert.doesNotMatch(text, /Chat 0|Summary 0|You:|Claude:/u, 'browser-local models never get them');
});

test('a search of one project finds only the chats that it names, before other chats can take their places', async () => {
  const { graph, search, found } = setup({ chats: 40 });
  graph.addProject();
  await search.rebuild();
  const project = uuid(PROJECT);
  const inProject = (options: NativeRagSearchOptions) => found({ project, ...options });
  const [first, last] = [chatIds(0), chatIds(39)].map(({ root }) => uuid(root)) as [string, string];
  const allOf = (index: number) => [...questionsOf(index), uuid(chatIds(index).answer)];

  assert.deepEqual(await inProject({ pastChats: true, projectChats: [last] }), allOf(39));
  assert.deepEqual(await inProject({ pastChats: true, projectChats: [first, last], askingChat: first }), allOf(39));
  assert.deepEqual(await inProject({ pastChats: true, projectChats: [] }), []);
  assert.deepEqual(await inProject({ pastChats: true }), [], 'without a list there are no chats, not all of them');
  assert.deepEqual(await inProject({ projectChats: [last] }), [], 'a list alone is no request for past chats');
  const note = { pastChats: true, projectChats: [uuid(TEA_NOTE), uuid(PAGE)] };
  assert.ok(!(await inProject(note)).includes(uuid(TEA_NOTE)), 'the list cannot bring a note from outside');
});

test('a saved or updated chat is indexed again by itself, without the other chats', async () => {
  const { graph, search, embedded, forget } = setup();
  await search.rebuild();
  await search.refresh([uuid(TEA_NOTE)]);
  forget();
  graph.addChat(1);
  await search.refresh([uuid(chatIds(1).root)]);
  assert.deepEqual([embedded.notes.length, embedded.answers.length], [2, 1]);
  assert.ok([...embedded.notes, ...embedded.answers].every((text) => text.includes('Chat 1')));

  forget();
  graph.add(chatIds(1).summary, chatIds(1).root, 'Summary 1: a better tea kettle.');
  await search.refresh([uuid(chatIds(1).summary)]);
  assert.equal(embedded.notes.length, 1);
  assert.match(embedded.notes[0] ?? '', /better tea kettle/u);
});

test('a changed note is not a reason to read the page with the chats', async () => {
  const { graph, search } = setup();
  await search.rebuild();
  graph.pageReads.length = 0;
  await search.refresh([uuid(TEA_NOTE)]);
  assert.deepEqual(graph.pageReads, [NOTES_PAGE]);
});

test('a changed setting counts at the next refresh, without a new build', async () => {
  const { search, chosen, embedded, forget, found, storage } = setup({ parts: { questions: false, answers: false } });
  await search.rebuild();
  assert.deepEqual(await found(), [uuid(TEA_NOTE)]);
  forget();
  Object.assign(chosen, { questions: true, answers: true });
  search.recheckPastChats();
  await search.refresh([uuid(PAGE)]);
  assert.deepEqual([embedded.notes.length, embedded.answers.length], [2, 1], 'the note keeps its vector');
  assert.equal((await found()).length, 4);

  Object.assign(chosen, { questions: false, answers: false });
  assert.ok(!(await found()).includes(uuid(chatIds(0).root)), 'off counts at once');
  search.recheckPastChats();
  await search.refresh([uuid(PAGE)]);
  assert.deepEqual(await found(), [uuid(TEA_NOTE)]);
  const saved = [...storage.values.entries()].filter(([key]) => key.includes('shard'));
  assert.ok(!JSON.stringify(saved).includes(uuid(chatIds(0).root)), 'nothing of the chats stays on disk');
  assert.ok(!saved.some(([key]) => key.includes('rag-chats/')));
});

test('with a list of chats but no project, the list decides and the notes stay', async () => {
  // More other chats than one search scores, so without the list none of them would leave room for the right one.
  const { search } = setup({ chats: 230 });
  await search.rebuild();
  const wanted = chatIds(229);
  const refsFor = async (projectChats: readonly string[]) => {
    const options = { ...{ locality: 'cloud', purpose: 'requested' }, pastChats: true, limit: 30 } as const;
    return (await search.searchRefs('tea', { ...options, projectChats })).map((ref) => ref.uuid);
  };
  const found = await refsFor([uuid(wanted.root)]);
  assert.deepEqual(found.toSorted(), [TEA_NOTE, wanted.root, wanted.question, wanted.answer].map(uuid).toSorted());
  assert.deepEqual(await refsFor([]), [uuid(TEA_NOTE)]);
});

test('an index from before past chats were in it gets them at its first refresh', async () => {
  const before = setup({ parts: { questions: false, answers: false } });
  await before.search.rebuild();
  const later = setup();
  for (const [key, value] of before.storage.values) later.storage.values.set(key, value);
  assert.equal((await later.found()).length, 1);
  await later.search.refresh([uuid(TEA_NOTE)]);
  assert.equal((await later.found()).length, 4);
  assert.equal(later.embedded.notes.length, 2, 'the notes are not embedded again');
});

test('the saved indexes hold no text of a chat', async () => {
  const { search, storage } = setup();
  await search.rebuild();
  assert.doesNotMatch(JSON.stringify([...storage.values]), /tea|80 degrees|bitter/u);
});

test('both parts are indexed unless you turn them off', () => {
  assert.deepEqual(pastChatPartsForSettings({}), { questions: true, answers: true });
  assert.deepEqual(pastChatPartsForSettings({ indexChatSummaries: false, indexChatAnswers: false }), {
    questions: false,
    answers: false,
  });
  assert.deepEqual(chatHistoryAccess({}), { mentions: true, jobs: true, local: true });
  assert.deepEqual(chatHistoryAccess({ chatHistoryJobs: false }), { mentions: true, jobs: false, local: true });
  assert.ok(chatHistorySettings().every((setting) => setting.type === 'boolean' && setting.default === true));
  assert.deepEqual(
    pastChatSettings().map((setting) => [setting.type, setting.default]),
    [
      ['boolean', true],
      ['boolean', true],
    ],
  );
});

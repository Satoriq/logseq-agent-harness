import { datedBody } from '../src/projects/meeting-date.ts';
import { today } from '../../core/src/projects/project-entries.ts';
import { ChatStore } from '../src/chats/chat-store/index.ts';
import type { Provider } from '../src/providers/provider-types.ts';
import assert from 'node:assert/strict';
import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { AppAccess } from '../../core/src/contracts/orchestrator-settings.ts';
import type { FileAttachment } from '../../core/src/contracts/chat-records.ts';
import { projectOverview } from '../../core/src/projects/project-overview.ts';
import { ProjectImporter } from '../src/projects/project-importer.ts';
import { fingerprint, ImportLedger } from '../src/tools/graph-write-tools/import-ledger.ts';
import { writeTools } from '../src/tools/graph-write-tools/index.ts';
import type { ToolContext } from '../src/tools/tool-contracts/index.ts';
import { AI_ACCESS } from './fixtures/fake-graph.ts';
import { fullGraph, GARDEN, MEETINGS, PRIVATE_TAG, uuid } from './fixtures/project-graph.ts';

const TALK = 'Ann: one\nBob: two\nAnn: three\nBob: four';
const PLAN = '# Beds\n\nFirst part\n\n## Soil\n- clay\n\nLast part';

type Options = { context?: Partial<ToolContext>; access?: AppAccess; files?: FileAttachment[] };

async function garden({ context, access, files = [] }: Options = {}) {
  const graph = fullGraph();
  const { dependencies, logseq } = graph;
  const folder = await mkdtemp(join(tmpdir(), 'lsai-import-'));
  const ledger = new ImportLedger(join(folder, 'imports.json'));
  const runDir = await mkdtemp(join(folder, 'run-'));
  const cards: { title: string; target: string; text: string; warnings: readonly string[]; isAuto: boolean }[] = [];
  const writeDependencies = {
    ...dependencies,
    ...{ run: logseq.run, graph: 'AI Sandbox', writeGraphs: ['AI Sandbox'], runDir, imports: ledger },
    aiTagEnabled: async () => false,
    chatFiles: async () => files,
    ...(access ? { appAccess: async () => access } : {}),
  };
  const tool = writeTools(writeDependencies).find(({ name }) => name === 'import_to_project');
  assert.ok(tool);
  const toolContext: ToolContext = {
    ...{ locality: 'cloud', homeProject: uuid(GARDEN), chatId: 'c' },
    approve: async (card) => {
      const isAuto = card.auto === true && card.alwaysAsk !== true;
      const text = 'text' in card.body ? card.body.text : '';
      cards.push({ title: card.title, target: card.target, text, warnings: card.warnings, isAuto });
      return {
        view: { ...card, id: 'a', chatId: 'c', turnId: 't', createdAt: 0 },
        decision: { decision: 'apply', reason: isAuto ? 'auto' : 'user' },
      };
    },
    ...context,
  };
  const call = async (args: Record<string, unknown>): Promise<string> => (await tool.run(args, toolContext)).text;
  const blocks = () => [...logseq.byId.values()];
  const find = (title: string) => blocks().find((block) => block.title === title);
  const under = (title: string): string[] => {
    const parent = find(title)?.id;
    const children = blocks().filter((block) => block.parent === parent);
    return children.toSorted((a, b) => ((a.order ?? '') < (b.order ?? '') ? -1 : 1)).map((block) => block.title);
  };
  const importer = new ProjectImporter(writeDependencies, ledger);
  return { ...graph, call, cards, find, under, importer, runDir };
}

test('a transcript becomes one block on a page that the project links to, and twice changes nothing', async () => {
  const { call, cards, find, under, runDir } = await garden();
  const args = { kind: 'meeting', title: 'Weekly', text: TALK, date: '2026-03-03', people: ['Ann', 'Bob'] };
  assert.match(await call(args), /^Applied: imported "Weekly \(2026-03-03\)" \[id:/);
  assert.equal(cards[0]?.title, 'Import a meeting');
  assert.match(
    cards[0]?.text ?? '',
    /- Weekly \(2026-03-03\)\n {2}- Date: 2026-03-03\n {2}- People: Ann, Bob\n {2}- Ann: one/,
  );
  assert.deepEqual(under('Meetings'), ['[[Garden meetings 2]]']);
  assert.deepEqual(under('Weekly (2026-03-03)'), [
    'Date: 2026-03-03',
    'People: Ann, Bob',
    'Ann: one Bob: two Ann: three Bob: four',
  ]);
  assert.deepEqual(await readdir(runDir), []);
  await assert.rejects(call(args), /has the same text/);
  await call({ ...args, title: 'Second' });
  assert.equal(find('Second (2026-03-03)')?.page, find('Garden meetings 2')?.id, 'the same page while it has room');
  assert.equal(cards.length, 2);
});

test('a changed document changes only what is different, and never what the user wrote', async () => {
  const { call, cards, find, under, put } = await garden();
  const args = { kind: 'document', title: 'Beds', text: PLAN };
  await call(args);
  assert.deepEqual(under('Beds'), ['First part', 'Soil']);
  const item = find('Beds')!;
  const first = find('First part')?.uuid;
  put(9001, 'My own remark', { page: item.page, parent: item.id, order: 'zz' });
  find('clay')!.title = 'clay and sand';

  await call({ ...args, text: PLAN.replace('First part', 'First part\n\nNew part').replace('clay', 'loam') });
  assert.equal(cards[1]?.title, 'Update an imported file');
  assert.equal(find('First part')?.uuid, first, 'an unchanged part stays the same block');
  assert.ok(find('New part') && find('loam') && find('My own remark'));
  assert.ok(find('clay and sand'), 'the user changed it, so it stays');
  assert.deepEqual(cards[1]?.warnings, []);

  await call({ ...args, text: PLAN.replace('First part', 'First part').replace('clay', 'loam') });
  assert.equal(find('New part'), undefined);
  assert.match(cards[2]?.warnings[0] ?? '', /Removes 1 block of the earlier import/);
});

test('a text file from the chat can be imported, and bad input is refused before a card', async () => {
  const { call, cards, find } = await garden({ files: [{ type: 'file', name: 'Soil 2026-04-05.md', text: PLAN }] });
  await call({ kind: 'document' });
  assert.ok(find('Beds'), 'the title inside the file');
  await assert.rejects(call({ kind: 'document', file: 2 }), /no such file/);
  await assert.rejects(call({ kind: 'song', title: 'x', text: 'y' }), /meeting or document/);
  await assert.rejects(call({ kind: 'document', text: 'y' }), /"title" is needed/);
  await assert.rejects(call({ kind: 'document', title: 'x', text: 'y', date: 'soon' }), /must be a day/);
  assert.equal(cards.length, 1);
});

test('a connected app imports without a card only when the user allowed Import, and removals always ask', async () => {
  const context = { client: 'codex' };
  const args = { kind: 'document', title: 'Beds', text: PLAN };
  const asking = await garden({ context, access: { add: true, edit: true, delete: true, import: false } });
  await asking.call(args);
  assert.equal(asking.cards[0]?.isAuto, false);
  const allowed = await garden({ context, access: { add: false, edit: false, delete: false, import: true } });
  await allowed.call(args);
  await allowed.call({ ...args, text: '# Beds\n\nFirst part\n\nOther' });
  assert.deepEqual(
    allowed.cards.map(({ isAuto }) => isAuto),
    [true, false],
  );
});

test('a page of a private part is private too, and an older one is offered to be marked', async () => {
  const { importer, garden: place, find, dependencies } = await garden();
  const { reader } = dependencies;
  const wholeReader = {
    pageByTitle: (title: string) => reader.pageByTitle(title),
    pageBlocksWithChainsComplete: (id: number) => reader.pageBlocks(id),
    byIds: (ids: readonly number[]) => reader.byIds([...ids]),
    childIds: (ids: readonly number[], kind: 'pages' | 'blocks') => reader.childIds([...ids], kind),
    childBlocks: (ids: readonly number[]) => reader.childBlocks([...ids]),
    backlinks: (id: number, limit: number) => reader.backlinks(id, limit),
  };
  const overview = () => projectOverview({ reader: wholeReader as never, policy: dependencies.policy }, uuid(GARDEN));
  place(9010, 'Meetings', { parent: GARDEN, order: 'c0', tags: [PRIVATE_TAG] });
  const file = { name: 'a.txt', kind: 'meeting', text: TALK } as const;
  assert.equal((await importer.preview(uuid(GARDEN), file)).state, 'new');
  assert.equal(find('Garden meetings 2'), undefined, 'a preview writes nothing');
  const result = await importer.import(uuid(GARDEN), file);
  assert.deepEqual([result.state, result.page, result.added], ['new', 'Garden meetings 2', 1]);
  const page = find('Garden meetings 2')!;
  assert.deepEqual(page.tags, [PRIVATE_TAG]);
  assert.equal((await importer.import(uuid(GARDEN), file)).state, 'same');

  page.tags = [];
  assert.deepEqual((await overview()).unmarkedPages, ['Garden meetings 2']);
  await importer.markPrivate(uuid(GARDEN));
  assert.deepEqual(page.tags, [PRIVATE_TAG]);
  assert.deepEqual((await overview()).unmarkedPages, []);
  const failed = await importer.preview(uuid(GARDEN), { name: 'b.txt', kind: 'meeting', text: '' });
  assert.match(failed.error ?? '', /no text/);
});

/** "Meetings" of the project links to the page "Garden meetings", which has a private and a half private meeting. */
async function gardenWithMeetings(options: Options = {}, page: Record<string, unknown> = {}) {
  const place = await garden(options);
  const { garden: line, put, logseq } = place;
  const hidden = { tags: [PRIVATE_TAG] };
  line(9020, 'Meetings', { parent: GARDEN, order: 'c0' });
  line(9021, `[[${uuid(MEETINGS)}]]`, { parent: 9020, order: 'a0', refs: [MEETINGS] });
  put(9022, 'Weekly', { page: MEETINGS, parent: MEETINGS, order: 'b0', ...hidden });
  put(9023, TALK.replaceAll('\n', ' '), { page: MEETINGS, parent: 9022, order: 'a0' });
  put(9024, 'Standup', { page: MEETINGS, parent: MEETINGS, order: 'b1' });
  put(9025, 'Ann: secret', { page: MEETINGS, parent: 9024, order: 'a0', ...hidden });
  Object.assign(logseq.byId.get(MEETINGS)!, page);
  const ledger = new ImportLedger(join(place.runDir, '..', 'imports.json'));
  for (const [item, part, text] of [
    [9022, 9023, TALK.replaceAll('\n', ' ')],
    [9024, 9025, 'Ann: secret'],
  ] as const) {
    await ledger.save(uuid(item), [{ uuid: uuid(part), fingerprint: fingerprint(`0 ${text}`) }]);
  }
  return { ...place, blockCount: () => logseq.byId.size, has: (id: number) => logseq.byId.has(id) };
}

test('a cloud model can neither compare its text with a private meeting nor remove a private part', async () => {
  const { call, cards, has } = await gardenWithMeetings();
  assert.match(await call({ kind: 'meeting', title: 'Weekly', text: TALK }), /added 1 block$/);
  assert.match(await call({ kind: 'meeting', title: 'Standup', text: 'Bob: other' }), /added 1 block$/);
  assert.match(await call({ kind: 'meeting', title: 'Standup', text: 'Ann: secret' }), /added 1 block/);
  assert.ok(has(9023) && has(9025));
  assert.equal(cards[0]?.title, 'Import a meeting', 'the private one is not there for it');
});

test('nothing is imported beside a page or a part that is hidden from the one who imports', async () => {
  const args = { kind: 'meeting', title: 'New', text: TALK };
  const cloud = await gardenWithMeetings({}, { tags: [PRIVATE_TAG] });
  await assert.rejects(cloud.call(args), /hidden from this AI/);
  const user = await gardenWithMeetings();
  const none = { id: 9030, title: 'none', page: MEETINGS, parent: 9025, createdFromProperty: 196 };
  user.put(none.id, none.title, { ...none, order: 'a0' });
  Object.assign(user.logseq.byId.get(9025)!, { tags: [], props: { [AI_ACCESS]: none.id } });
  const before = user.blockCount();
  const file = { name: 'Standup.txt', kind: 'meeting', text: 'Ann: secret' } as const;
  const result = await user.importer.import(uuid(GARDEN), file);
  assert.deepEqual([result.state, user.blockCount()], ['failed', before]);
  assert.match(result.error ?? '', /hidden from AI/);
});

test('what a local model imports is kept from cloud models, and what the user picks is not', async () => {
  const args = { kind: 'meeting', title: 'Private talk', text: TALK };
  const local = await garden({ context: { locality: 'local' } });
  await local.call(args);
  assert.ok(local.find('Private talk')?.props?.[AI_ACCESS]);
  assert.match(local.cards[0]?.target ?? '', /for local models only$/);
  const user = await garden();
  await user.importer.import(uuid(GARDEN), { name: 'Picked.txt', kind: 'meeting', text: TALK });
  assert.equal(user.find('Picked')?.props, undefined);
});

test('the page after a full private one is private too, also when #private is no rule any more', async () => {
  const full = await gardenWithMeetings({ context: { locality: 'local' } }, { tags: [PRIVATE_TAG] });
  for (let id = 20_000; id < 23_001; id += 1) full.put(id, 'x', { page: MEETINGS, parent: MEETINGS, order: 'c' });
  await full.call({ kind: 'meeting', title: 'New', text: TALK });
  assert.deepEqual(full.find('Garden meetings 2')?.tags, [PRIVATE_TAG]);

  const noRule = await garden({ context: { locality: 'local' } });
  noRule.dependencies.policy.setLevels({ local: [], none: [], cloud: [] });
  noRule.put(9040, 'local-only', { page: GARDEN, parent: 9010, order: 'a0', createdFromProperty: 196 });
  noRule.garden(9010, 'Meetings', { parent: GARDEN, order: 'c0', props: { [AI_ACCESS]: 9040 } });
  await noRule.call({ kind: 'meeting', title: 'New', text: TALK });
  assert.ok(noRule.find('Garden meetings 2')?.props?.[AI_ACCESS]);
});

test('a project that the open graph does not have is said to be in another graph, and nothing is written', async () => {
  const { importer } = await garden();
  const file = { name: 'Plan.md', kind: 'document', text: PLAN } as const;
  const result = await importer.import('00000000-0000-4000-8000-00000000dead', file);
  assert.equal(result.state, 'failed');
  assert.match(result.error ?? '', /not in the graph that the Orchestrator has open/);
});

test('meeting notes precede the transcript and chat storage is opt-in', async () => {
  const { importer, under, find, runDir, logseq } = await garden();
  const store = new ChatStore(runDir);
  const project = uuid(GARDEN);
  const file = { name: 'Weekly.txt', kind: 'meeting', text: TALK } as const;
  const result = await importer.import(project, file);
  assert.ok(result.uuid);
  const request = {
    uuid: result.uuid,
    prompt: 'Focus on dates',
    saveChat: false,
    choice: { provider: 'test', model: 'notes', effort: 'high' as const },
  };
  let calls = 0;
  const provider: Provider = {
    id: 'test',
    label: 'Test',
    locality: 'cloud',
    models: async () => [{ id: 'notes', label: 'Notes', efforts: ['high'] }],
    runTurn: async () => {
      throw new Error('Unexpected chat turn');
    },
    complete: async ({ question, effort, systemPrompt }) => {
      assert.match(systemPrompt ?? '', /Capture decisions/);
      assert.match(systemPrompt ?? '', /Meeting date/);
      calls++;
      assert.equal(effort, 'high');
      assert.match(question, /Focus on dates/);
      assert.match(question, /Ann: one/);
      assert.doesNotMatch(question, /Decisions/);
      return 'Meeting date: 2026-11-03\n## Decisions\n- [[No decision]] @ai\n## Open questions\n- None\n## Summary for agents\n- Planning';
    },
  };
  const generate = () =>
    importer.generate(project, request, { providers: [provider], store, guidance: 'Capture decisions' });
  await generate();
  assert.deepEqual(await store.list(), []);
  assert.equal(logseq.writes.at(-1)?.options?.pos, 'first-child');
  assert.deepEqual(
    under('Weekly').sort(),
    ['Decisions', 'Open questions', 'Summary for agents', 'People: Ann, Bob', TALK.replaceAll('\n', ' ')].sort(),
  );
  assert.deepEqual(under('Summary for agents'), [`Meeting date: 2026-11-03 · [[${uuid(210)}]]`, 'Planning']);
  assert.doesNotMatch(under('Decisions').join(''), /\[\[|@ai/);
  assert.equal((await importer.preview(project, file)).state, 'same');
  request.saveChat = true;
  const { chatId, answer } = await generate();
  assert.ok(answer.includes(`## Summary for agents\n- Meeting date: 2026-11-03 · [[${uuid(210)}]]`));
  assert.ok(chatId);
  assert.equal((await store.get(chatId))?.project, project);
  assert.deepEqual(
    (await store.messages(chatId)).map(({ role }) => role),
    ['user', 'assistant'],
  );
  logseq.byId.get(210)!.tags = [PRIVATE_TAG];
  request.saveChat = false;
  const hidden = await generate();
  assert.equal(hidden.journal, undefined);
  assert.match(hidden.answer, /Meeting date: 2026-11-03/);
  assert.ok(!hidden.answer.includes(uuid(210)));
  find('Weekly')!.tags = [PRIVATE_TAG];
  await assert.rejects(generate());
  assert.equal(calls, 3);
});

test('meeting dates prefer context, then the imported day, then the local day', () => {
  const context = { title: 'Weekly', lines: [{ text: 'Date: 2026-03-04' }] };
  assert.equal(datedBody('Meeting date: 2026-03-02\nNotes', context).date, '2026-03-02');
  assert.equal(datedBody('Meeting date: unknown\nNotes', context).date, '2026-03-04');
  assert.equal(datedBody('Notes', { title: 'Weekly (2026-02-01)', lines: [] }).date, '2026-02-01');
  assert.deepEqual(
    datedBody('Meeting date: 2026-02-30\nNotes', { title: 'Weekly', lines: [{ text: 'Due 2026-11-03' }] }),
    { date: today(), body: 'Notes' },
  );
});

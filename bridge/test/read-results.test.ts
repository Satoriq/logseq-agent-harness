import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Locality } from '../../core/src/policy/privacy-policy.ts';
import { policyLevelsFromPills } from '../../core/src/policy/privacy-levels.ts';
import { GraphReader } from '../src/graph/graph-reader/index.ts';
import { Policy } from '../src/policy/privacy-policy/index.ts';
import { readTools } from '../src/tools/graph-read-tools.ts';
import { FakeLogseq, sampleEntities } from './fixtures/fake-graph.ts';
import type { E } from './fixtures/fake-graph.ts';

/** What a model gets from the read tools: journal days, task statuses, the order of links and where a block stands. */

const PRIVATE_TAG = 195;
const LINKED_PAGE = 197;
const SHARE_TAG = 700;
const uuid = (id: number): string => `20000000-0000-4000-8000-${String(id).padStart(12, '0')}`;
const page = (id: number, title: string, extra: Partial<E> = {}): E => ({
  ...{ id, uuid: uuid(id), title, name: title.toLowerCase() },
  ...extra,
});
const block = (id: number, title: string, pageId: number, extra: Partial<E> = {}): E => ({
  ...{ id, uuid: uuid(id), title, page: pageId, parent: pageId, order: `a${id}` },
  ...extra,
});
const linking = (id: number, title: string, pageId: number, extra: Partial<E> = {}): E =>
  block(id, `${title} [[AI Test 2]]`, pageId, { refs: [LINKED_PAGE], ...extra });

function graphWith(rows: readonly E[], cloudPills: string[] = []) {
  const ids = new Set(rows.map(({ id }) => id));
  const entities = [...sampleEntities().filter(({ id }) => !ids.has(id)), ...rows];
  const reader = new GraphReader({ graph: 'AI Sandbox', run: new FakeLogseq({ entities }).run });
  const policy = new Policy({ deny: [], allow: [] });
  policy.setLevels(policyLevelsFromPills({ local: ['#private'], cloud: cloudPills, none: [] }));
  const tools = readTools({ reader, policy, ensureGraph: async () => {} });
  const read = async (name: string, args: Record<string, unknown>, locality: Locality = 'cloud'): Promise<string> => {
    const tool = tools.find((candidate) => candidate.name === name);
    assert.ok(tool, name);
    return (await tool.run(args, { locality })).text;
  };
  return { read };
}

const PRIVATE_DAY = page(801, 'Nov 4th, 2026', { journalDay: 20261104, tags: [PRIVATE_TAG] });

test('a journal day works as a page title, and a private journal looks missing to a cloud model', async () => {
  const { read } = graphWith([PRIVATE_DAY, block(802, 'Called the clinic', 801)]);
  const byTitle = await read('get_page', { title: 'Nov 3rd, 2026' });
  assert.match(byTitle, /Journal apples entry/);
  assert.equal(await read('get_page', { title: '2026-11-03' }), byTitle);
  assert.match(await read('get_pages', { titles: ['2026-11-03'] }), /Journal apples entry/);

  for (const [name, args] of [
    ['get_page', { title: '2026-11-04' }],
    ['get_pages', { titles: ['2026-11-04'] }],
    ['get_backlinks', { title: '2026-11-04' }],
  ] as const) {
    const text = await read(name, args);
    assert.match(text, /^No page named "2026-11-04"/, name);
    assert.doesNotMatch(text, /Nov 4th|clinic/, name);
  }

  assert.match(await read('get_page', { title: '2026-11-04' }, 'local'), /Called the clinic/);
});

test('a page that is called like a day comes before the journal of that day', async () => {
  const { read } = graphWith([page(803, 'Today'), block(804, 'Things to do in one day', 803)]);
  assert.match(await read('get_page', { title: 'today' }), /Things to do in one day/);
});

test('a private page that is called like a day does not hide the journal of that day', async () => {
  const { read } = graphWith([page(805, '2026-11-03', { tags: [PRIVATE_TAG] }), block(806, 'Called the clinic', 805)]);
  for (const [name, args, expected] of [
    ['get_page', { title: '2026-11-03' }, /Journal apples entry/],
    ['get_pages', { titles: ['2026-11-03'] }, /Journal apples entry/],
    ['get_backlinks', { title: '2026-11-03' }, /^No blocks link to "2026-11-03"/],
  ] as const) {
    const text = await read(name, args);
    assert.match(text, expected, name);
    assert.doesNotMatch(text, /clinic/, name);
  }

  assert.match(await read('get_page', { title: '2026-11-03' }, 'local'), /Called the clinic/);
});

test('"open" lists what still needs something, and a status counts however it is written', async () => {
  const task = (id: number, title: string, status: string): E => block(id, title, LINKED_PAGE, { status });
  const { read } = graphWith([
    task(811, 'Paint the fence', 'Doing'),
    task(812, 'Check the bill', 'In Review'),
    task(813, 'Sell the bike', 'Done'),
    task(814, 'Learn Dutch', 'Canceled'),
    task(815, 'Ask the landlord', 'Waiting'),
  ]);
  const open = await read('list_tasks', { status: 'open' });
  for (const title of ['Buy apples', 'Paint the fence', 'Check the bill', 'Ask the landlord'])
    assert.ok(open.includes(title), title);
  assert.doesNotMatch(open, /Sell the bike|Learn Dutch/);

  for (const written of ['In Review', 'in-review', 'IN_REVIEW'])
    assert.match(await read('list_tasks', { status: written }), /Check the bill/, written);
  assert.match(await read('list_tasks', { status: 'in progress' }), /Paint the fence/);
  assert.match(await read('list_tasks', { status: 'waiting' }), /Ask the landlord/);
  assert.equal(await read('list_tasks', { status: 'blocked' }), 'No tasks with the status "blocked".');
  await assert.rejects(read('list_tasks', { status: 'todo; drop' }), /"status" must be a word/);
});

test('links come newest first, each with the lines that it stands under', async () => {
  const { read } = graphWith([
    page(820, 'Nov 1st, 2026', { journalDay: 20261101 }),
    page(821, 'Nov 5th, 2026', { journalDay: 20261105 }),
    linking(822, 'First idea for', 820),
    block(823, 'Meeting with Ann', 821),
    linking(824, 'Decided to stop', 821, { parent: 823 }),
  ]);
  const text = await read('get_backlinks', { title: 'AI Test 2' });
  assert.match(text, /Nov 5th, 2026 › Meeting with Ann › Decided to stop/);
  assert.ok(text.indexOf('Decided to stop') < text.indexOf('First idea for'));
});

test('a link that may be shown does not tell on the hidden lines and the hidden page above it', async () => {
  const { read } = graphWith(
    [
      page(SHARE_TAG, 'share', { ident: 'user.class/share-1' }),
      page(LINKED_PAGE, 'AI Test 2', { tags: [SHARE_TAG] }),
      page(830, 'Diary of Oksana'),
      block(831, 'Salary talk', 830),
      linking(832, 'Shared line about', 830, { parent: 831, tags: [SHARE_TAG] }),
    ],
    ['#share'],
  );
  for (const [name, args] of [
    ['get_backlinks', { title: 'AI Test 2' }],
    ['get_pages', { titles: ['AI Test 2'], backlinks: true }],
    ['search_blocks', { query: 'shared line' }],
    ['get_block', { uuid: uuid(832) }],
  ] as const) {
    const text = await read(name, args);
    assert.match(text, /Shared line about/, name);
    assert.doesNotMatch(text, /Oksana|Salary/, name);
  }
});

test('a found block is shown up to the fact at its end', async () => {
  const long = `The invoice of the plumber ${'with many details '.repeat(35)}was 480 euros`;
  const { read } = graphWith([block(840, long, LINKED_PAGE)]);
  assert.match(await read('search_blocks', { query: 'invoice plumber' }), /was 480 euros/);
});

const RULES = 'Rules of the house stand on this long sheet. '.repeat(25);

test('of a very long block, a search shows the part with the words and its tags', async () => {
  const long = `${RULES}The yard lends the tent for a deposit of 50. ${RULES}`;
  const { read } = graphWith([
    page(SHARE_TAG, 'Boatyard', { ident: 'user.class/boatyard-1' }),
    block(841, long, LINKED_PAGE, { tags: [SHARE_TAG] }),
  ]);
  const text = await read('search_blocks', { query: 'deposit tent' });
  assert.match(text, /AI Test 2 › ….+The yard lends the tent for a deposit of 50\..+… #Boatyard {2}\[id:/);
  assert.ok(text.length < 600, `${text.length} characters`);
  assert.ok((await read('get_block', { uuid: uuid(841) })).length > 2_000, 'get_block reads more of it');
});

test('the name of a private page does not decide which part of a long block is shown', async () => {
  const rows = [
    page(850, 'Salary of Oksana', { tags: [PRIVATE_TAG] }),
    block(851, `The yard is open. ${RULES}Lunch with [[Salary of Oksana]] at noon. ${RULES}`, LINKED_PAGE, {
      refs: [850],
    }),
  ];
  const { read } = graphWith(rows);
  const text = await read('search_blocks', { query: 'yard salary Oksana' });
  assert.match(text, /In none of these results: salary, oksana/);
  assert.match(text, /› The yard is open\./);
  assert.doesNotMatch(text, /Lunch|\[hidden\]|Salary of/);
  assert.match(await read('search_blocks', { query: 'salary Oksana' }, 'local'), /Lunch with \[\[Salary of Oksana\]\]/);
});

test('a result that was cut says how to read on', async () => {
  const lines = Array.from({ length: 400 }, (_, index) => block(900 + index, `Line ${index} ${'x'.repeat(90)}`, 194));
  const text = await graphWith(lines).read('get_page', { title: 'AI Test' });
  assert.match(text, /\[output truncated: ask for less .* get_block\]$/);
});

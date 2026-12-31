import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NORMAL_SEARCH } from '../../core/src/contracts/search-settings.ts';
import { GraphReader } from '../src/graph/graph-reader/index.ts';
import { Policy } from '../src/policy/privacy-policy/index.ts';
import { readTools } from '../src/tools/graph-read-tools.ts';
import { GraphError } from '../../core/src/graph/graph-query.ts';
import { wordQuery } from '../../core/src/tools/word-search.ts';
import { FakeLogseq, sampleEntities } from './fixtures/fake-graph.ts';
import type { FakeOptions } from './fixtures/fake-graph.ts';

type Entity = NonNullable<FakeOptions['entities']>[number];
const PRIVATE_TAG = 195;
const uuid = (id: number): string => `10000000-0000-4000-8000-${String(id).padStart(12, '0')}`;
const block = (id: number, title: string, extra: Partial<Entity> = {}): Entity => ({
  ...{ id, uuid: uuid(id), title, page: 194, parent: 194, order: String(id) },
  ...extra,
});
const page = (id: number, title: string, extra: Partial<Entity> = {}): Entity => ({
  ...{ id, uuid: uuid(id), title, name: title.toLowerCase() },
  ...extra,
});

function searchIn(rows: Entity[]) {
  const fake = new FakeLogseq({ graph: 'AI Sandbox', entities: [...sampleEntities(), ...rows] });
  const reader = new GraphReader({ graph: 'AI Sandbox', run: fake.run });
  const policy = new Policy({ deny: [], allow: [] });
  const tool = readTools({ reader, policy, ensureGraph: async () => {} }).find(({ name }) => name === 'search_blocks');
  assert.ok(tool);
  const search = async (query: string, args: Record<string, unknown> = {}, wordResults?: number) => {
    const searchLimits = wordResults === undefined ? undefined : { ...NORMAL_SEARCH, wordResults };
    const { text, sentUuids } = await tool.run({ query, ...args }, { locality: 'cloud', searchLimits });
    return { text, ids: sentUuids.map((sent) => Number(sent.slice(-12))) };
  };
  return { fake, reader, search };
}

const stems = (query: string): string[] => wordQuery(query).words.map(({ stem }) => stem);

test('words are found apart, the whole phrase comes first and weak matches are left out', async () => {
  const { search } = searchIn([
    block(8001, 'The pump started to whine'),
    block(8002, 'A pump whine again'),
    block(8003, 'Bought a pumpkin'),
    block(8004, 'Paint the fence'),
  ]);
  assert.deepEqual((await search('pump whine')).ids, [8002, 8001]);
  assert.deepEqual((await search('"pump whine"')).ids, [8002, 8001], 'quotes around the query change nothing');
  assert.equal((await search('zebra')).text, 'No matching blocks.');
});

test('a chat can allow fewer results than a search may bring', async () => {
  const { search } = searchIn([1, 2, 3, 4].map((id) => block(8000 + id, `The pump number ${id}`)));
  assert.equal((await search('pump', { limit: 50 })).ids.length, 4);
  assert.equal((await search('pump', { limit: 50 }, 2)).ids.length, 2);
  assert.equal((await search('pump', {}, 2)).ids.length, 2);
});

test('the result names the words that none of its blocks has', async () => {
  const { search } = searchIn([block(8001, 'The pump started to whine')]);
  assert.match((await search('pump whine submarine')).text, /^In none of these results: submarine$/mu);
  assert.doesNotMatch((await search('pump whine')).text, /In none of these/u);
});

test('a query becomes stems, numbers stay whole, and Chinese is split into pairs', () => {
  assert.deepEqual(stems('varnishing the doors').sort(), ['door', 'varnish']);
  assert.deepEqual(stems('1,050 3/4'), ['1,050', '3/4']);
  assert.deepEqual(stems('обігрівач').sort(), ['обігрів']);
  assert.deepEqual(stems('太阳能板'), ['太阳', '阳能', '能板']);
  assert.deepEqual(wordQuery('C++'), { phrase: 'c++', words: [] });
  assert.ok(stems(Array.from({ length: 80 }, (_, index) => `word${index}`).join(' ')).length <= 24);
});

test('common words of Ukrainian, Chinese and Japanese are not looked up', () => {
  assert.deepEqual(stems('Скільки коштувала поїздка до Львова?'), ['коштува', 'поїзд', 'Львов'.toLowerCase()]);
  assert.deepEqual(stems('我们什么时候装修厨房'), ['装修', '修厨', '厨房']);
  assert.deepEqual(stems('目的地'), ['目的', '的地'], 'a common character inside a word stays');
  assert.deepEqual(stems('キッチンの予算はいくらですか'), ['キッチン', '予算']);
  assert.deepEqual(stems('コーヒーについて'), ['コーヒー']);
});

test('a search of only common words still finds the whole phrase', async () => {
  const { search } = searchIn([block(8001, 'Що це було'), block(8002, 'Це кіт')]);
  assert.deepEqual((await search('що це')).ids, [8001]);
});

test('a query without words is searched as it is', async () => {
  const { search } = searchIn([block(8001, 'Learn C++ this year'), block(8002, 'A cat')]);
  assert.deepEqual((await search('C++')).ids, [8001]);
});

test('the name of a linked page counts, although the text only has its UUID', async () => {
  const { search } = searchIn([
    page(8100, 'Tom Achterberg'),
    block(8101, `[[${uuid(8100)}]] brings the epoxy`, { refs: [8100] }),
    block(8102, 'Nothing about them here', { refs: [8100] }),
  ]);
  assert.deepEqual((await search('Achterberg epoxy')).ids, [8101]);
  assert.deepEqual((await search('Achterberg')).ids, [8101]);
});

test('a private name in a link changes neither the hits nor their order', async () => {
  const { search } = searchIn([
    page(8200, 'HiddenCanary900', { tags: [PRIVATE_TAG] }),
    block(8201, `Observation of a long walk with [[${uuid(8200)}]]`, { refs: [8200] }),
    block(8202, 'Observation'),
  ]);
  const plain = await search('observation walrus99');
  const probe = await search('observation hiddencanary900');
  assert.deepEqual(plain.ids, [8202, 8201]);
  assert.deepEqual(probe.ids, plain.ids);
  assert.match(probe.text, /In none of these results: hiddencanary900/u);
  assert.deepEqual((await search('hiddencanary900')).ids, []);
});

test('a guess at a private name moves no block, also when the matches come in several batches', async () => {
  const others = Array.from({ length: 250 }, (_, index) => block(9000 + index, 'Observation'));
  const { search } = searchIn([
    page(8200, 'HiddenCanary900', { tags: [PRIVATE_TAG] }),
    block(8201, `Observation with [[${uuid(8200)}]]`, { refs: [8200] }),
    ...others,
  ]);

  for (const offset of [0, 50, 100, 200, 250]) {
    const plain = await search('observation walrus99', { offset, limit: 50 });
    const probe = await search('observation hiddencanary900', { offset, limit: 50 });
    assert.deepEqual(probe.ids, plain.ids, `from ${offset}`);
  }
});

test('hidden blocks that fit best change nothing for the reader', async () => {
  const open = [block(8301, 'Orbit of the moon'), block(8302, 'Orbit'), block(8303, 'Moon')];
  const hidden = Array.from({ length: 250 }, (_, index) => block(8400 + index, 'Orbit moon', { tags: [PRIVATE_TAG] }));
  const alone = await searchIn(open).search('orbit moon');
  const among = await searchIn([...open, ...hidden]).search('orbit moon');
  assert.deepEqual(among, alone);
  assert.deepEqual(among.ids, [8301, 8303, 8302]);
});

const renovation = (count: number): Entity[] =>
  Array.from({ length: count }, (_, index) => block(8010 + index, `Renovation, part ${index}`));

test('a rare word counts more than a longer common one', async () => {
  const { search } = searchIn([block(8001, 'Oak in the kitchen'), ...renovation(4)]);
  assert.equal((await search('renovation oak')).ids[0], 8001);
});

test('private notes and private names in links do not make a word common', async () => {
  const open = [block(8001, 'Oak in the kitchen'), ...renovation(4)];
  const hidden = Array.from({ length: 250 }, (_, index) => block(8400 + index, 'Oak', { tags: [PRIVATE_TAG] }));
  const linked = [
    page(8200, 'Oak Person', { tags: [PRIVATE_TAG] }),
    ...[8201, 8202, 8203, 8204, 8205, 8206].map((id) => block(id, `Met [[${uuid(8200)}]]`, { refs: [8200] })),
  ];
  const alone = await searchIn(open).search('renovation oak');
  assert.deepEqual(await searchIn([...open, ...hidden]).search('renovation oak'), alone);
  assert.deepEqual((await searchIn([...open, ...linked]).search('renovation oak')).ids, alone.ids);
});

test('pages of results follow each other without a gap or a repeat', async () => {
  const { search } = searchIn(
    Array.from({ length: 230 }, (_, index) =>
      block(9000 + index, ['Orbit moon', 'Orbit only', 'Moon only'][index % 3] ?? ''),
    ),
  );
  const seen: number[] = [];

  for (let offset = 0; offset < 230; offset += 50) {
    seen.push(...(await search('moon orbit', { offset, limit: 50 })).ids);
  }

  assert.equal(new Set(seen).size, 230);
  assert.equal(seen.length, 230);
  assert.ok(
    seen.slice(0, 77).every((id) => (id - 9000) % 3 === 0),
    'blocks with both words come first',
  );
});

test('a graph that lists too many matches at once is asked for one word at a time', async () => {
  const { reader, search } = searchIn([block(8001, 'The pump started to whine')]);
  reader.blocksWithWords = async () => {
    throw new GraphError('result-limit', 'too many');
  };
  assert.deepEqual((await search('pump whine')).ids, [8001]);
});

test('words go to the graph as inputs, never as part of the query', async () => {
  const { fake, search } = searchIn([]);
  await search('moon"] [?x');
  const asked = fake.calls.filter(({ options }) => String(options?.query).includes('[?text ...]'));
  assert.equal(asked.length, 2);
  for (const { options } of asked) assert.doesNotMatch(String(options?.query), /moon/u);
});

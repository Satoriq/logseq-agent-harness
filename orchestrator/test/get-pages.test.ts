import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ToolContext } from '../../core/src/contracts/tool.ts';
import { GraphReader } from '../src/graph/graph-reader/index.ts';
import { Policy } from '../src/policy/privacy-policy/index.ts';
import { readTools } from '../src/tools/graph-read-tools.ts';
import { AI_ACCESS, FakeLogseq } from './fixtures/fake-graph.ts';

const PAGE = 'AI Test';
const LINKED_PAGE = 'AI Test 2';
const HIDDEN_PAGE = 'Secret Project';

function setup() {
  const fake = new FakeLogseq();
  const reader = new GraphReader({ run: fake.run, graph: 'AI Sandbox' });
  const policy = new Policy({ deny: [], allow: [] });
  const tools = readTools({ reader, policy, ensureGraph: async () => {} });
  const read = (name: string, args: Record<string, unknown>, context: Partial<ToolContext> = {}) => {
    const tool = tools.find((candidate) => candidate.name === name);
    assert.ok(tool, name);
    return tool.run(args, { locality: 'cloud', ...context });
  };
  const add = (id: number, title: string, more: Record<string, unknown>) =>
    fake.byId.set(id, { id, uuid: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`, title, ...more });
  return { fake, read, add, tools };
}

test('activity lists all ten page names in full', () => {
  const tool = setup().tools.find((candidate) => candidate.name === 'get_pages');
  const titles = Array.from({ length: 10 }, (_, i) => `Sprint ${i} ${'x'.repeat(80)}`);
  assert.equal(tool?.label?.({ titles }), `reading pages "${titles.join('", "')}"`);
});

test('several pages at once say the same as one at a time, with the blocks that link to them', async () => {
  const { read } = setup();
  const both = await read('get_pages', { titles: [LINKED_PAGE, PAGE], backlinks: true });
  const pages = await Promise.all([LINKED_PAGE, PAGE].map((title) => read('get_page', { title })));
  const links = await read('get_backlinks', { title: LINKED_PAGE });
  assert.equal(
    both.text,
    `${pages[0]?.text}\nLinked from:\n${links.text}\n\n${pages[1]?.text}\nLinked from: (no blocks)`,
  );
  const sent = new Set([...pages, links].flatMap(({ sentUuids }) => sentUuids));
  assert.deepEqual(new Set(both.sentUuids), sent);
  assert.doesNotMatch(both.text, /secret|Local only/i);
});

test('ten pages with their backlinks start no more programs than one', async () => {
  const { fake, read, add } = setup();
  const titles = Array.from({ length: 10 }, (_, index) => `Stop ${index}`);
  titles.forEach((title, index) => {
    add(5000 + index, title, { name: title.toLowerCase() });
    const place = { page: 5000 + index, parent: 5000 + index, order: 'a0' };
    add(5100 + index, `On to [[Stop ${index + 1}]]`, { ...place, ...(index < 9 ? { refs: [5001 + index] } : {}) });
  });
  await read('get_page', { title: titles[0] });
  const callsFor = async (args: Record<string, unknown>) => {
    const before = fake.calls.length;
    const { text } = await read('get_pages', args);
    return { text, calls: fake.calls.length - before };
  };
  const one = await callsFor({ titles: titles.slice(1, 2), backlinks: true });
  const ten = await callsFor({ titles, backlinks: true });
  assert.ok(ten.calls <= 5, `${ten.calls} calls`);
  assert.ok(one.calls <= 5, `${one.calls} calls`);
  assert.equal(ten.text.match(/^Page "/gm)?.length, 10);
  assert.equal(ten.text.match(/^Linked from:$/gm)?.length, 9);
});

test('a hidden page reads like a missing one, and a title counts once in any case', async () => {
  const { read } = setup();
  const { text, sentUuids } = await read('get_pages', { titles: ['Nope', HIDDEN_PAGE.toUpperCase(), HIDDEN_PAGE] });
  const missing = (title: string) => `No page named "${title}". search_pages finds the exact title by a part of it.`;
  assert.equal(text, `${missing('Nope')}\n\n${missing(HIDDEN_PAGE)}`);
  assert.deepEqual(sentUuids, []);
});

test('pages that do not fit are named and do not count as sent', async () => {
  const { fake, read } = setup();
  const { text, sentUuids } = await read('get_pages', { titles: [PAGE, LINKED_PAGE] }, { toolChars: 120 });
  assert.match(text, /^Not read, because this result is full: "AI Test 2"\. Ask for them in another call\./);
  assert.doesNotMatch(text, /Buy apples/);
  assert.ok(!sentUuids.includes(fake.byId.get(207)?.uuid ?? ''));
});

test('a page that much links to says where the rest is', async () => {
  const { read, add } = setup();
  for (let index = 0; index < 25; index += 1)
    add(6000 + index, `Seen [[${LINKED_PAGE}]]`, { page: 194, parent: 194, order: `b${index}`, refs: [197] });
  const { text } = await read('get_pages', { titles: [LINKED_PAGE], backlinks: true });
  assert.equal(text.match(/^- AI Test › Seen /gm)?.length, 20);
  assert.match(text, /more blocks link here: get_backlinks for "AI Test 2" with offset 20/);
});

test('only a list of one to ten titles is accepted', async () => {
  const { read } = setup();
  const tooMany = Array.from({ length: 11 }, (_, index) => `Page ${index}`);
  for (const titles of [undefined, 'AI Test', [], tooMany, [''], [7], ['a\0b'], ['x'.repeat(301)]])
    await assert.rejects(read('get_pages', { titles }), /"titles" must be a list of 1 to 10 page titles/);
});

test('a mark counts at once when its property is new in the graph', async () => {
  const { fake, read } = setup();
  const property = fake.byId.get(196);
  const marks = [201, 205].map((id) => fake.byId.get(id));
  assert.ok(property);
  fake.byId.delete(196);
  const props = marks.map((node) => node?.props);
  for (const node of marks) delete node?.props;
  assert.match((await read('get_page', { title: PAGE })).text, /Totally secret note/);

  fake.byId.set(196, property);
  marks.forEach((node, index) => Object.assign(node ?? {}, { props: props[index] }));
  assert.deepEqual(Object.keys(props[1] ?? {}), [AI_ACCESS]);
  const { text, sentUuids } = await read('get_page', { title: PAGE });
  assert.doesNotMatch(text, /Totally secret note|Local only note/);
  assert.ok(!sentUuids.includes(fake.byId.get(205)?.uuid ?? ''));
});

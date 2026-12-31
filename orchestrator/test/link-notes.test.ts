import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { ApprovalRequest } from '../../core/src/contracts/approval.ts';
import { argumentMapTool } from '../../core/src/arguments/argument-map-tool.ts';
import { noteLinkText, relationOf } from '../../core/src/arguments/argument-links.ts';
import { GraphReader } from '../src/graph/graph-reader/index.ts';
import { Policy } from '../src/policy/privacy-policy/index.ts';
import { graphWrites } from '../src/tools/graph-write-tools/index.ts';
import type { ToolContext } from '../src/tools/tool-contracts/index.ts';
import { FakeBatches } from './fixtures/fake-batch.ts';
import { FakeLogseq } from './fixtures/fake-graph.ts';
import type { E } from './fixtures/fake-graph.ts';

const GRAPH = 'AI Sandbox';
const uuid = (id: number): string => `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`;
const JOURNAL = 600;
const CALL = 601;
const DETAIL = 602;
const HOME = 610;
const HEADING = 611;
const PRIVATE_TAG = 195;

/** A journal day with two notes, and a page with a heading that one of them belongs under. */
async function setup() {
  const fake = new FakeLogseq();
  const put = (id: number, title: string, place: Partial<E> = {}): void => {
    fake.byId.set(id, { id, uuid: uuid(id), title, ...place });
  };
  put(JOURNAL, 'Dec 24th, 2026', { name: 'dec 24th, 2026', journalDay: 20261224 });
  put(CALL, 'The plumber comes on Friday', { page: JOURNAL, parent: JOURNAL, order: 'a0' });
  put(DETAIL, 'He needs the water off', { page: JOURNAL, parent: CALL, order: 'a0' });
  put(HOME, 'Kitchen', { name: 'kitchen' });
  put(HEADING, 'Visits', { page: HOME, parent: HOME, order: 'a0' });
  const reader = new GraphReader({ run: fake.run, graph: GRAPH });
  const policy = new Policy({ deny: [], allow: [] });
  const ensureGraph = async (): Promise<void> => {};
  const { tools } = graphWrites({
    ...{ run: fake.run, applyBatch: new FakeBatches(fake).apply, reader, policy, ensureGraph },
    ...{ graph: GRAPH, writeGraphs: [GRAPH], runDir: await mkdtemp(join(tmpdir(), 'lsai-link-')) },
  });
  const cards: ApprovalRequest[] = [];
  const all = [...tools, argumentMapTool({ reader, policy, ensureGraph })];
  const call = async (name: string, args: Record<string, unknown>, context: Partial<ToolContext> = {}) => {
    const tool = all.find((candidate) => candidate.name === name);
    assert.ok(tool, name);
    const result = await tool.run(args, {
      ...{ locality: 'cloud', chatId: 'c', turnId: 't' },
      approve: async (approval) => {
        cards.push(approval);
        const view = { ...approval, id: `card-${cards.length}`, chatId: 'c', turnId: 't', createdAt: 0 };
        return { view, decision: { decision: 'apply', reason: 'user' } };
      },
      ...context,
    });
    return result.text;
  };
  const under = (id: number): E[] => [...fake.byId.values()].filter(({ parent }) => parent === id);
  /** A line as Logseq stores it: the link is also in its references. */
  const argue = (id: number, claim: number, relation: 'supports' | 'opposes', evidence: number, page = HOME): void =>
    put(id, noteLinkText(uuid(evidence), relation), { page, parent: claim, order: `b${id}`, refs: [evidence] });
  return { fake, put, cards, call, under, argue };
}

test('notes of a day are linked in several places with one card, and stay as they were', async () => {
  const s = await setup();
  const links = [
    { note: uuid(CALL), parent_uuid: uuid(HEADING) },
    { note: uuid(DETAIL), page: 'AI Test 2' },
  ];
  assert.match(await s.call('link_notes', { links }), /added 2 links/);
  assert.equal(s.cards.length, 1);
  assert.equal(s.cards[0]?.title, 'Link 2 notes');
  assert.match(JSON.stringify(s.cards[0]?.body), /Kitchen.*plumber comes on Friday.*AI Test 2.*water off/);
  assert.deepEqual(
    s.under(HEADING).map(({ title }) => title),
    [`[[${uuid(CALL)}]]`],
  );
  assert.equal(s.fake.byId.get(CALL)?.title, 'The plumber comes on Friday');
  assert.equal(s.fake.byId.get(CALL)?.parent, JOURNAL);
});

test('a link that is there already, or that would point at itself, is refused', async () => {
  const s = await setup();
  s.put(620, `[[${uuid(CALL)}]]`, { page: HOME, parent: HEADING, order: 'a0', refs: [CALL] });
  const link = (place: Record<string, unknown>) => s.call('link_notes', { links: [{ note: uuid(CALL), ...place }] });
  await assert.rejects(link({ parent_uuid: uuid(HEADING) }), /already linked there/);
  await assert.rejects(link({ page: 'Kitchen' }), /already linked there/, 'anywhere on the page counts');
  await assert.rejects(link({ parent_uuid: uuid(CALL) }), /already there/);
  await assert.rejects(link({ page: 'Dec 24th, 2026' }), /already there/);
  await assert.rejects(link({ page: 'Kitchen', relation: 'supports' }), /goes under its claim/);
  assert.equal(s.cards.length, 0);
});

test('a hidden note can be neither linked nor linked from', async () => {
  const s = await setup();
  s.put(630, 'SECRET #private', {
    page: JOURNAL,
    parent: JOURNAL,
    order: 'a9',
    tags: [PRIVATE_TAG],
    refs: [PRIVATE_TAG],
  });
  await assert.rejects(s.call('link_notes', { links: [{ note: uuid(630), page: 'Kitchen' }] }), /No block with id/);
  const under = s.call('link_notes', { links: [{ note: uuid(CALL), parent_uuid: uuid(630) }] });
  await assert.rejects(under, (error: Error) => !error.message.includes('SECRET'));
});

test('a map shows both sides of a claim, and follows evidence that is a claim itself', async () => {
  const s = await setup();
  s.put(640, 'We should move', { page: HOME, parent: HOME, order: 'b0' });
  s.argue(641, 640, 'supports', CALL);
  s.argue(642, 640, 'opposes', DETAIL);
  s.argue(643, DETAIL, 'supports', 199, JOURNAL);
  for (const start of [{ page: 'Kitchen' }, { uuid: uuid(CALL) }]) {
    const text = await s.call('argument_map', start);
    assert.match(text, /We should move {2}\[id:[^\]]+\] \(contested\)/);
    assert.match(text, /- supports: The plumber comes on Friday/);
    assert.match(text, /- opposes: He needs the water off/);
    assert.match(text, /water off {2}\[id:[^\]]+\] \(only supported\)/);
    assert.match(text, /n601 -->\|supports\| n640/);
    assert.match(text, /n602 -.->\|opposes\| n640/);
  }
  assert.match(await s.call('argument_map', { page: 'AI Test 2' }), /No claim here/);
});

test('hidden evidence and hidden claims are missing from the map', async () => {
  const s = await setup();
  s.put(640, 'We should move', { page: HOME, parent: HOME, order: 'b0' });
  s.put(650, 'SECRET_EVIDENCE', { page: HOME, parent: HOME, order: 'b1', tags: [PRIVATE_TAG] });
  s.argue(641, 640, 'supports', CALL);
  s.argue(642, 640, 'opposes', 650);
  s.argue(643, 650, 'supports', CALL);
  const text = await s.call('argument_map', { page: 'Kitchen' });
  assert.match(text, /We should move/);
  assert.doesNotMatch(text, /SECRET_EVIDENCE|opposes/);
  assert.doesNotMatch(await s.call('argument_map', { uuid: uuid(CALL) }), /SECRET_EVIDENCE/);
  assert.match(await s.call('argument_map', { uuid: uuid(650) }), /no such page or block/);
});

test('a line typed by hand counts, and ordinary text does not', () => {
  assert.equal(relationOf(`supported by [[${uuid(1)}]]`), 'supports');
  assert.equal(relationOf(`Opposed by: ((${uuid(1)}))`), 'opposes');
  assert.equal(relationOf('Supported by: my brother'), null);
  assert.equal(relationOf(noteLinkText(uuid(1))), null);
});

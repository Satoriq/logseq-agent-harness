import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GraphReader } from '../src/graph/graph-reader/index.ts';
import { Policy } from '../src/policy/privacy-policy/index.ts';
import { NoteSources } from '../src/rag/note-sources.ts';
import { readTools } from '../src/tools/graph-read-tools.ts';
import { FakeLogseq, sampleEntities } from './fixtures/fake-graph.ts';
import type { FakeOptions } from './fixtures/fake-graph.ts';
import { ALL_NOTES, type SearchScope } from '../../core/src/tools/search-scope.ts';

type Entity = NonNullable<FakeOptions['entities']>[number];
const uuid = (id: number) => `10000000-0000-4000-8000-${String(id).padStart(12, '0')}`;
const block = (id: number, extra: Partial<Entity> = {}): Entity => ({
  id,
  uuid: uuid(id),
  title: `Orbit ${id}`,
  page: 194,
  parent: 194,
  order: String(id),
  ...extra,
});
function fixture(rows: Entity[]) {
  const graph = 'AI Sandbox';
  const fake = new FakeLogseq({ graph, entities: [...sampleEntities(), ...rows] });
  const reader = new GraphReader({ graph, run: fake.run });
  const deps = { reader, policy: new Policy({ deny: [], allow: [] }), ensureGraph: async () => {} };
  const tools = readTools(deps);
  return {
    fake,
    policy: deps.policy,
    sources: new NoteSources(deps),
    run: (name: string, args: Record<string, unknown>, searchScope?: SearchScope, toolChars?: number) => {
      const tool = tools.find((item) => item.name === name);
      assert.ok(tool);
      return tool.run(args, { locality: 'cloud', searchScope, ...(toolChars ? { toolChars } : {}) });
    },
  };
}

test('hidden matches never consume offsets or announce another page, including past row 200', async () => {
  const hidden = Array.from({ length: 202 }, (_, i) => block(3000 + i, { tags: [195] }));
  const { run } = fixture([...hidden, block(4000), block(4001, { status: 'Todo' }), block(4002, { tags: [195] })]);
  const args = { query: 'Orbit', limit: 1 };
  const first = await run('search_blocks', args);
  assert.match(first.text, /Next offset: 1/);
  assert.deepEqual(first.sentUuids, [uuid(4001)], 'of two that fit as well, the newer one comes first');
  const last = await run('search_blocks', { ...args, offset: 1 });
  assert.doesNotMatch(last.text, /Next offset/);
  assert.deepEqual(last.sentUuids, [uuid(4000)]);
  const scoped = await run('search_blocks', args, { ...ALL_NOTES, source: 'tasks' });
  assert.deepEqual(scoped.sentUuids, [uuid(4001)]);
});

test('property values beyond 500 and task pages beyond 50 remain reachable', async () => {
  const ident = 'user.property/BatchCode-Ab12cdEf';
  const rows = Array.from({ length: 501 }, (_, i) =>
    block(4001 + i, { status: 'Doing', props: { [ident]: i === 500 ? 'needle' : 'other' } }),
  );
  const { run } = fixture([
    { id: 4000, uuid: uuid(4000), title: 'Batch', name: 'batch', ident, ptype: 'string' },
    ...rows,
  ]);
  assert.match((await run('find_by_property', { name: 'Batch', value: 'needle' })).text, /Orbit 4501/);
  const last = await run('list_tasks', { status: 'doing', offset: 500, limit: 50 });
  assert.deepEqual(last.sentUuids, [uuid(4501)]);
  assert.doesNotMatch(last.text, /Next offset/);
});

test('a list that is too long for a small model ends at a row, and its next offset loses none', async () => {
  const rows = Array.from({ length: 60 }, (_, i) => block(4001 + i, { status: 'Doing' }));
  const { run } = fixture(rows);
  const whole = await run('list_tasks', { status: 'doing', limit: 50 });
  const read: string[] = [];

  for (let offset: number | undefined = 0; offset !== undefined;) {
    const page = await run('list_tasks', { status: 'doing', offset, limit: 50 }, undefined, 1_000);
    assert.ok(page.text.length <= 1_000);
    assert.doesNotMatch(page.text, /truncated/);
    read.push(...page.sentUuids);
    const next = /Next offset: (\d+)/.exec(page.text)?.[1];
    offset = next === undefined ? undefined : Number(next);
  }

  assert.equal(whole.sentUuids.length, 50);
  assert.deepEqual(new Set(read).size, 60);
  assert.equal(read.length, 60, 'no row comes twice');
});

test('one page pull per render and a fresh privacy check after a tag change', async () => {
  const rows = [block(4001), block(4002)];
  const { sources, fake } = fixture(rows);
  const refs = rows.map(({ uuid }) => ({ uuid, ordinal: 0 }));
  const visible = await sources.render(refs, { locality: 'cloud' });
  assert.equal(visible.sources.length, 2);
  assert.equal(fake.calls.filter((call) => String(call.options?.query).includes('[?e :block/page ?page]')).length, 1);
  fake.byId.get(4001)!.tags = [195];
  const next = await sources.render(refs, { locality: 'cloud' });
  assert.deepEqual(
    next.sources.map((item) => item.uuid),
    [uuid(4002)],
  );
});

test('temporal searches distinguish creation from edits and intersect with the user scope', async () => {
  const early = new Date(2026, 0, 31, 23, 59).getTime();
  const late = new Date(2026, 1, 1, 0, 0).getTime();
  const { run } = fixture([
    block(6000, { created: early, updated: late }),
    block(6001, { created: late, updated: late }),
  ]);
  const args = { query: 'Orbit', from: '2026-02-01', to: '2026-02-01' };
  const created = await run('search_blocks', args);
  assert.deepEqual(created.sentUuids, [uuid(6001)]);
  const edited = await run('search_blocks', { ...args, date_field: 'updated' }, { ...ALL_NOTES, to: '2026-01-31' });
  assert.deepEqual(edited.sentUuids, [uuid(6000)]);
  assert.match(edited.text, /created .*updated /);
  await assert.rejects(run('search_blocks', { ...args, to: '2026-02-30' }), /real date/);
  await assert.rejects(run('search_blocks', { ...args, to: '2026-01-31' }), /start day/);
});

test('a stale or out-of-scope reference supplied by the panel is checked again at the Orchestrator', async () => {
  const { sources } = fixture([block(4001), block(4002, { status: 'Todo' })]);
  const refs = [4001, 4002].map((id) => ({ uuid: uuid(id), ordinal: 0 }));
  const scoped = await sources.render(refs, { locality: 'cloud', searchScope: { ...ALL_NOTES, source: 'tasks' } });
  assert.deepEqual(
    scoped.sources.map((source) => source.uuid),
    [uuid(4002)],
  );
  assert.match(scoped.text, /^\[1\]/);
  assert.doesNotMatch(scoped.text, /Orbit 4001/);
});

test('a private link alone cannot select a public result or advance its visible offset', async () => {
  const privateTitle = 'HiddenCanary900';
  const { run } = fixture([
    { id: 7100, uuid: uuid(7100), name: privateTitle.toLowerCase(), title: privateTitle, tags: [195] },
    block(7101, { title: `Public observation [[${privateTitle}]]`, refs: [7100] }),
    block(7102, { title: `Another observation [[${privateTitle}]]`, refs: [7100] }),
  ]);
  const publicHit = await run('search_blocks', { query: 'Public observation' });
  assert.match(publicHit.text, /Public observation/);
  assert.doesNotMatch(publicHit.text, /HiddenCanary900/);
  const probe = await run('search_blocks', { query: privateTitle, limit: 1 });
  assert.equal(probe.text, 'No matching blocks.');
  assert.deepEqual(probe.sentUuids, []);
});

test('property filters cannot match private text nested in a public reference label', async () => {
  const { P } = await import('./fixtures/fake-graph.ts');
  const { run } = fixture([
    { id: 7200, uuid: uuid(7200), name: 'hiddenlabel912', title: 'HiddenLabel912', tags: [195] },
    block(7201, { title: 'Visible label [[HiddenLabel912]]', refs: [7200] }),
    block(7202, { props: { [P.project]: [7201] } }),
  ]);
  const visible = await run('find_by_property', { name: 'project', value: 'Visible label' });
  assert.match(visible.text, /Orbit 7202/);
  assert.doesNotMatch(visible.text, /HiddenLabel912/);
  const probe = await run('find_by_property', { name: 'project', value: 'HiddenLabel912' });
  assert.doesNotMatch(probe.text, /Orbit 7202/);
});

test('task list redacts private links in the page title of a visible task', async () => {
  const { run } = fixture([
    { id: 7300, uuid: uuid(7300), name: 'hiddentitle913', title: 'HiddenTitle913', tags: [195] },
    {
      id: 7301,
      uuid: uuid(7301),
      name: 'project [[hiddentitle913]]',
      title: 'Project [[HiddenTitle913]]',
      refs: [7300],
    },
    block(7302, { page: 7301, parent: 7301, status: 'Todo' }),
  ]);
  const tasks = await run('list_tasks', {});
  assert.match(tasks.text, /Orbit 7302/);
  assert.doesNotMatch(tasks.text, /HiddenTitle913/);
});

test('custom skills and withheld citation labels allow automatic memory', async () => {
  const { allowsAutomaticMemory } = await import('../src/memory/memory-saving/index.ts');
  const event = {
    type: 'turn.start',
    data: { provider: 'test', model: 'test' },
    turnId: 't',
    epoch: 'test',
    seq: 1,
    ts: 0,
  } as const;
  const message = { id: 'm', role: 'user' as const, parts: [], ts: 0, meta: { turnId: 't' } };
  const events = [event];
  assert.equal(allowsAutomaticMemory([message], events, 't'), true);
  for (const extra of [{ ragSources: [] }, { skills: [{ uuid: uuid(3), name: 'My custom skill' }] }]) {
    assert.equal(allowsAutomaticMemory([{ ...message, meta: { ...message.meta, ...extra } }], events, 't'), true);
  }
});

test('journal filters cannot identify a withheld parent of a cloud-visible block', async () => {
  const { policy, run, sources } = fixture([
    { id: 7400, uuid: uuid(7400), name: 'shared', title: 'Shared' },
    block(7401, { page: 210, parent: 210, tags: [7400] }),
  ]);
  policy.setLevels({ local: [], cloud: [{ kind: 'tag', tag: 'shared', source: '#shared' }], none: [] });
  const args = { query: 'Orbit 7401' };
  const visible = await run('search_blocks', args);
  assert.deepEqual(visible.sentUuids, [uuid(7401)]);
  assert.doesNotMatch(visible.text, /Nov 3rd/);
  const period = { from: '2026-11-03', to: '2026-11-03' };
  const scoped = await run('search_blocks', { ...args, ...period, date_field: 'journal' });
  assert.deepEqual(scoped.sentUuids, []);
  assert.deepEqual((await run('search_blocks', args, { ...ALL_NOTES, source: 'journals' })).sentUuids, []);
  const notes = await sources.render([{ uuid: uuid(7401), ordinal: 0 }], {
    locality: 'cloud',
    searchScope: { ...ALL_NOTES, ...period, date: 'journal' },
  });
  assert.equal(notes.text, '');
});

test('a stale skill reference cannot supply instructions through note retrieval', async () => {
  const { sources } = fixture([
    { id: 7500, uuid: uuid(7500), title: 'AI skills', name: 'ai skills' },
    block(7501, { page: 7500, parent: 7500, title: 'SkillCanary337' }),
  ]);
  for (const locality of ['cloud', 'local'] as const) {
    for (const client of [undefined, 'linked-app']) {
      const notes = await sources.render([{ uuid: uuid(7501), ordinal: 0 }], { locality, client });
      assert.equal(notes.text, '');
      assert.deepEqual(notes.sources, []);
    }
  }
});

test('a tag label or inline tag cannot show a withheld link in task and note results', async () => {
  const { run, sources } = fixture([
    { id: 7600, uuid: uuid(7600), name: 'tagcanary924', title: 'TagCanary924', tags: [195] },
    { id: 7601, uuid: uuid(7601), name: 'topic [[tagcanary924]]', title: 'Topic [[TagCanary924]]', refs: [7600] },
    block(7602, { status: 'Todo', tags: [7601] }),
    block(7603, { status: 'Todo', title: 'Launch #TagCanary924', tags: [7600] }),
  ]);
  const tasks = await run('list_tasks', {});
  assert.match(tasks.text, /Orbit 7602/);
  assert.doesNotMatch(tasks.text, /TagCanary924/);
  const notes = await sources.render(
    [7602, 7603].map((id) => ({ uuid: uuid(id), ordinal: 0 })),
    { locality: 'cloud' },
  );
  assert.doesNotMatch(JSON.stringify(notes), /TagCanary924/);
  assert.deepEqual((await run('search_blocks', { query: 'TagCanary924' })).sentUuids, []);
});

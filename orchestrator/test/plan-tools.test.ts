import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { ApprovalRequest } from '../../core/src/contracts/approval.ts';
import { GraphReader } from '../src/graph/graph-reader/index.ts';
import { Policy } from '../src/policy/privacy-policy/index.ts';
import { graphWrites } from '../src/tools/graph-write-tools/index.ts';
import type { ToolContext } from '../src/tools/tool-contracts/index.ts';
import { FakeBatches } from './fixtures/fake-batch.ts';
import { AI_ACCESS, FakeLogseq, type E } from './fixtures/fake-graph.ts';

const GRAPH = 'AI Sandbox';
const APPLES = 'a558ac4e-ae05-43f3-af22-f167c5f56975';
const STEP_ID = /\[id:([0-9a-f-]{36})\]/g;

async function setup({ hasGraphServer = true } = {}) {
  const fake = new FakeLogseq();
  fake.byId.set(260, { id: 260, uuid: 'task-class', title: 'Task', ident: 'logseq.class/Task' });
  const batches = new FakeBatches(fake);
  batches.isAvailable = hasGraphServer;
  const own = new Map<string, Set<string>>();
  const jobTasks = new Map<string, string>();
  const { tools, actions } = graphWrites({
    run: fake.run,
    applyBatch: batches.apply,
    reader: new GraphReader({ run: fake.run, graph: GRAPH }),
    policy: new Policy({ deny: [], allow: [] }),
    ensureGraph: async () => {},
    graph: GRAPH,
    writeGraphs: [GRAPH],
    jobTasks,
    runDir: await mkdtemp(join(tmpdir(), 'lsai-plan-')),
    own: {
      list: async (chatId) => own.get(chatId) ?? new Set(),
      add: async (chatId, uuids) => void own.set(chatId, new Set([...(own.get(chatId) ?? []), ...uuids])),
    },
  });

  const cards: ApprovalRequest[] = [];
  const undoable: string[] = [];
  const call = async (name: string, args: Record<string, unknown>, context: Partial<ToolContext> = {}) => {
    const tool = tools.find((candidate) => candidate.name === name);
    assert.ok(tool, name);
    const toolContext: ToolContext = {
      ...{ locality: 'cloud', chatId: 'c', turnId: 't' },
      approve: async (approval) => {
        cards.push(approval);
        const view = { ...approval, id: `card-${cards.length}`, chatId: 'c', turnId: 't', createdAt: 0 };
        return { view, decision: { decision: 'apply', reason: approval.auto ? 'auto' : 'user' } };
      },
      undoable: ({ id }) => void undoable.push(id),
      ...context,
    };
    return (await tool.run(args, toolContext)).text;
  };
  const start = async (steps = ['Book the hotel', 'Buy tickets']): Promise<string[]> => {
    const text = await call('start_plan', { title: 'Trip to Lviv', steps, page: 'AI Test 2' });
    assert.match(text, /^Applied: started the plan/);
    return [...text.matchAll(STEP_ID)].map(([, id]) => id as string);
  };
  const block = (uuid: string | undefined): E | undefined => [...fake.byId.values()].find((e) => e.uuid === uuid);
  const under = (uuid: string | undefined): E[] =>
    [...fake.byId.values()].filter(({ parent }) => parent === block(uuid)?.id);
  return { fake, batches, actions, jobTasks, cards, undoable, call, start, block, under };
}

for (const hasGraphServer of [true, false]) {
  test(`a plan is one approved card, and tasks in the notes (graph server: ${hasGraphServer})`, async () => {
    const s = await setup({ hasGraphServer });
    const [plan, hotel, tickets] = await s.start();
    assert.equal(s.cards.length, 1);
    assert.equal(s.cards[0]?.auto, undefined, 'you approve the plan');
    assert.equal(s.block(plan)?.status?.toLowerCase(), 'doing');
    assert.equal(s.block(hotel)?.status?.toLowerCase(), 'todo');
    assert.equal(s.block(tickets)?.parent, s.block(plan)?.id);
  });
}

test('progress needs no card, shows what it did, and can be taken back', async () => {
  const s = await setup();
  const [, hotel, tickets] = await s.start();
  const text = await s.call('update_plan', {
    steps: [
      { uuid: hotel, status: 'done', note: 'Booked, see [[Secret Project]] #todo' },
      { uuid: tickets, status: 'doing' },
    ],
  });
  assert.match(text, /^Applied: updated the plan: 1 Doing, 1 Done/);
  assert.equal(s.cards[1]?.auto, true);
  assert.equal(s.cards[1]?.title, 'Update the plan: 1 Doing, 1 Done');
  assert.equal(s.block(hotel)?.status, 'Done');
  assert.equal(s.block(tickets)?.status, 'Doing');
  const [note] = s.under(hotel);
  assert.ok(note);
  assert.doesNotMatch(note.title, /\[\[|#/, 'nobody read the note first, so it links and tags nothing');

  assert.deepEqual(s.undoable, ['card-1', 'card-2']);
  assert.equal(await s.actions.undoChange('card-2'), true);
  assert.equal(s.block(hotel)?.status, 'Todo');
  assert.equal(s.under(hotel).length, 0);
});

test('only steps from this chat: not your tasks, not those of another chat, not a canceled one', async () => {
  const s = await setup();
  const [, hotel] = await s.start();
  const update = (uuid: string | undefined, context?: Partial<ToolContext>) =>
    s.call('update_plan', { steps: [{ uuid, status: 'done' }] }, context);
  await assert.rejects(update('00000000-0000-4000-8000-000000000207'), /not a step of a plan from this chat/);
  await assert.rejects(update(APPLES), /not a step of a plan from this chat/);
  await assert.rejects(update(hotel, { chatId: 'other' }), /not a step of a plan from this chat/);
  s.block(hotel)!.status = 'Canceled';
  await assert.rejects(update(hotel), /is canceled, so leave it/);
  assert.equal(s.cards.length, 1);
});

test('a connected app gets a card for progress unless its Edit setting allows it', async () => {
  const s = await setup();
  const [, hotel] = await s.start();
  await s.call('update_plan', { steps: [{ uuid: hotel, status: 'done' }] }, { client: 'Claude Desktop' });
  assert.equal(s.cards[1]?.auto, undefined);
});

test("a local model's note stays with local models", async () => {
  const s = await setup();
  const [, hotel] = await s.start();
  const steps = [{ uuid: hotel, status: 'done', note: 'From a private note' }];
  await s.call('update_plan', { steps }, { locality: 'local' });
  const [note] = s.under(hotel);
  assert.equal(s.fake.byId.get(note?.props?.[AI_ACCESS] as number)?.title, 'local-only');
});

test('wrong input is refused before any card', async () => {
  const s = await setup();
  await assert.rejects(s.call('start_plan', { title: 'x', steps: [], page: 'AI Test 2' }), /list of 1 to/);
  await assert.rejects(s.call('start_plan', { title: ' ', steps: ['a'], page: 'AI Test 2' }), /one line/);
  await assert.rejects(s.call('start_plan', { title: 'x', steps: ['a'] }), /exactly one of/);
  const [, hotel] = await s.start();
  await assert.rejects(s.call('update_plan', { steps: [{ uuid: hotel, status: 'todo' }] }), /that status already/);
  await assert.rejects(s.call('update_plan', { steps: [{ uuid: hotel, status: 'nope' }] }), /must be one of/);
  assert.equal(s.cards.length, 1);
});

test('the chat of a job updates the subtasks of its task without a card, and nothing else of yours', async () => {
  const s = await setup();
  const id = (n: number) => `00000000-0000-4000-8000-000000000${n}`;
  const add = (n: number, parent: number, patch: Partial<E> = {}) =>
    s.fake.byId.set(n, {
      ...{ id: n, uuid: id(n), title: `Task ${n}`, page: 197, parent, order: `b${n}`, status: 'Todo', ...patch },
    });
  add(901, 197, { status: 'Doing' });
  add(902, 901);
  add(903, 902);
  add(904, 197);
  add(905, 901, { props: { [AI_ACCESS]: 203 } });
  s.jobTasks.set('c', id(901));
  const update = (uuids: number[], context?: Partial<ToolContext>) =>
    s.call('update_plan', { steps: uuids.map((n) => ({ uuid: id(n), status: 'done' })) }, context);

  assert.match(await update([901, 902, 903]), /2 Done/, 'the task itself is left to the Orchestrator');
  assert.deepEqual([s.cards.length, s.cards[0]?.auto], [1, true]);
  assert.deepEqual(
    [901, 902, 903].map((n) => s.fake.byId.get(n)?.status),
    ['Doing', 'Done', 'Done'],
  );
  await assert.rejects(update([901]), /gets its status when you finish/);
  await assert.rejects(update([904]), /not a step of a plan from this chat/);
  await assert.rejects(update([903], { chatId: 'other' }), /not a step of a plan from this chat/);
  await assert.rejects(update([905]), /No block with id/, 'a subtask that is only for local models');
});

test('a plan sets Logseq’s own status, also when a plugin or the user has a property with that name', async () => {
  const s = await setup();
  const own = { ident: 'plugin.property._other/status', ptype: 'default', public: true };
  s.fake.byId.set(970, { ...{ id: 970, uuid: 'own-status', title: 'status', name: 'status' }, ...own });
  const [, hotel] = await s.start();
  await s.call('update_plan', { steps: [{ uuid: hotel, status: 'doing' }] });
  assert.equal(s.block(hotel)?.status, 'Doing');
  assert.equal(s.block(hotel)?.props?.[own.ident], undefined);
});

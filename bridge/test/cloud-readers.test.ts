import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { ApprovalRequest } from '../../core/src/contracts/approval.ts';
import { CLOUD_READERS_WARNING } from '../../core/src/policy/cloud-readers.ts';
import { GraphReader } from '../src/graph/graph-reader/index.ts';
import { Policy } from '../src/policy/privacy-policy/index.ts';
import { writeTools } from '../src/tools/graph-write-tools/index.ts';
import { FakeLogseq } from './fixtures/fake-graph.ts';

const OPEN_BLOCK = 'a558ac4e-ae05-43f3-af22-f167c5f56975';
const PRIVATE_BLOCK = 'ef13d15c-eb66-4eb1-ab54-edbae48baa8e';
const ALLOW_ALL = { writes: true, edits: true, deletes: true };

type Call = { chatId?: string; locality?: 'local' | 'cloud'; isForChat?: boolean; answer?: 'apply' | 'reject' };

async function setup() {
  const fake = new FakeLogseq();
  const tools = writeTools({
    ...{ run: fake.run, reader: new GraphReader({ run: fake.run, graph: 'AI Sandbox' }) },
    ...{ policy: new Policy({ deny: [], allow: [] }), ensureGraph: async () => {} },
    ...{ graph: 'AI Sandbox', writeGraphs: ['AI Sandbox'] },
    runDir: await mkdtemp(join(tmpdir(), 'lsai-readers-')),
  });

  /** Every change is set to "Allow", so a card that still asks does so because of the warning. */
  const run = async (name: string, args: Record<string, unknown>, options: Call = {}): Promise<ApprovalRequest> => {
    const { chatId = 'chat', locality = 'local', isForChat = false, answer = 'apply' } = options;
    const cards: ApprovalRequest[] = [];
    await tools
      .find((tool) => tool.name === name)
      ?.run(args, {
        ...{ locality, chatId, turnId: 'turn', auto: ALLOW_ALL },
        approve: async (request) => {
          cards.push(request);
          return {
            view: { ...request, id: 'card', chatId, turnId: 'turn', createdAt: 0 },
            decision: { decision: answer, reason: 'user', ...(isForChat ? { isForChat } : {}) },
          };
        },
      });
    const [card] = cards;
    assert.ok(card, `${name} shows a card`);
    return card;
  };

  return { run, fake };
}

const warns = ({ warnings, alwaysAsk, offersChat }: ApprovalRequest): boolean => {
  const isWarned = warnings.includes(CLOUD_READERS_WARNING);
  assert.equal(offersChat === true, isWarned);
  if (isWarned) assert.equal(alwaysAsk, true, 'no setting and no "Apply all" skips it');
  return isWarned;
};

const OPEN_WRITES: readonly [tool: string, args: Record<string, unknown>][] = [
  ['insert_blocks', { page: 'AI Test', markdown: '- x' }],
  ['insert_blocks', { parent_uuid: OPEN_BLOCK, markdown: '- x' }],
  ['insert_blocks', { parent_uuid: PRIVATE_BLOCK, position: 'after', markdown: '- beside, so not private' }],
  ['create_task', { page: 'AI Test', content: 'x' }],
  ['start_plan', { page: 'AI Test', title: 'x', steps: ['y'] }],
  ['create_page', { title: 'Brand new' }],
  ['update_blocks', { edits: [{ uuid: OPEN_BLOCK, content: 'x' }] }],
];

for (const [index, [tool, args]] of OPEN_WRITES.entries()) {
  test(`a local model that writes where cloud models read is told on: ${tool} ${index + 1}`, async () => {
    const { run } = await setup();
    assert.equal(warns(await run(tool, args)), true);
    if (args.parent_uuid !== PRIVATE_BLOCK) {
      const { run: runAsCloud } = await setup();
      assert.equal(warns(await runAsCloud(tool, args, { locality: 'cloud' })), false);
    }
  });
}

test('a private place needs no warning: cloud models cannot read what goes there', async () => {
  const { run } = await setup();
  const inside = await run('insert_blocks', { parent_uuid: PRIVATE_BLOCK, markdown: '- x' });
  const edited = await run('update_blocks', { edits: [{ uuid: PRIVATE_BLOCK, content: 'x #private' }] });
  assert.deepEqual([warns(inside), warns(edited)], [false, false]);
  assert.equal(inside.auto, true);
});

test('"Allow for this chat" hides the warning in that chat only, and other answers do not', async () => {
  const { run } = await setup();
  const args = { page: 'AI Test', markdown: '- x' };
  assert.equal(warns(await run('insert_blocks', args)), true);
  assert.equal(warns(await run('insert_blocks', args, { answer: 'reject', isForChat: true })), true);
  assert.equal(warns(await run('insert_blocks', args, { isForChat: true })), true, 'Allow and Deny covered one change');

  const next = await run('insert_blocks', args);
  assert.deepEqual([warns(next), next.auto], [false, true], 'the settings of the chat decide again');
  assert.equal(warns(await run('insert_blocks', args, { chatId: 'other' })), true);
});

test('Deny writes nothing', async () => {
  const { run, fake } = await setup();
  await run('insert_blocks', { page: 'AI Test', markdown: '- x' }, { answer: 'reject' });
  assert.equal(fake.writes.length, 0);
});

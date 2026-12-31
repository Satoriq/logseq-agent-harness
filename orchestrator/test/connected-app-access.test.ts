import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ASK_FOR_ALL } from '../../core/src/contracts/orchestrator-settings.ts';
import type { AppAccess } from '../../core/src/contracts/orchestrator-settings.ts';
import { Settings } from '../src/configuration/orchestrator-settings/index.ts';
import type { ApprovalRequest } from '../src/approvals/approval-queue/index.ts';
import { writeTools } from '../src/tools/graph-write-tools/index.ts';
import type { ToolContext } from '../src/tools/tool-contracts/index.ts';
import { projectGraph, QUESTIONS, RULE, uuid } from './fixtures/project-graph.ts';

const ALLOW_ALL: AppAccess = { add: true, edit: true, delete: true, import: true };
const NOTE = 617;

/** Runs a write as Claude Desktop, or as a panel chat, and returns the request for its card. */
async function caller(access: AppAccess, client: string | undefined = 'claude-desktop') {
  const { logseq, dependencies, page, garden } = projectGraph();
  garden(675, 'With examples', { parent: RULE, order: 'a0' });
  page(616, 'Notes');
  garden(NOTE, 'Draft', { page: 616, parent: 616, order: 'a0' });
  const tools = writeTools({
    ...dependencies,
    ...{ run: logseq.run, graph: 'AI Sandbox', writeGraphs: ['AI Sandbox'] },
    runDir: await mkdtemp(join(tmpdir(), 'lsai-apps-')),
    // The old settings for panel chats, which must not reach an app.
    autoApply: 'all',
    autoApprove: async () => ({ writes: true, edits: true, deletes: true }),
    appAccess: async () => access,
  });
  const cards: ApprovalRequest[] = [];
  const context: ToolContext = {
    ...{ locality: 'cloud', chatId: 'apps', turnId: 't', ...(client ? { client } : {}) },
    approve: async (card) => {
      cards.push(card);
      return {
        view: { ...card, id: 'a', chatId: 'apps', turnId: 't', createdAt: 0 },
        decision: { decision: 'reject', reason: 'user' },
      };
    },
  };
  return async (name: string, args: Record<string, unknown>): Promise<ApprovalRequest> => {
    await tools.find((tool) => tool.name === name)?.run(args, context);
    return cards.at(-1) as ApprovalRequest;
  };
}

const skipsCard = (card: ApprovalRequest): boolean => card.auto === true && card.alwaysAsk !== true;

const CHANGES = {
  add: ['insert_blocks', { page: 'Notes', markdown: '- Ordinary note' }],
  edit: ['move_blocks', { moves: [{ uuid: uuid(NOTE), parent_uuid: uuid(QUESTIONS) }] }],
  delete: ['remove_blocks', { uuids: [uuid(NOTE)] }],
} as const;

test('an app asks for every change until you allow that kind, whatever panel chats may do', async () => {
  const asking = await caller(ASK_FOR_ALL);
  for (const [name, args] of Object.values(CHANGES)) assert.equal(skipsCard(await asking(name, args)), false, name);

  for (const allowed of ['add', 'edit', 'delete'] as const) {
    const app = await caller({ ...ASK_FOR_ALL, [allowed]: true });

    for (const [kind, [name, args]] of Object.entries(CHANGES)) {
      assert.equal(skipsCard(await app(name, args)), kind === allowed, `${kind} while only ${allowed} is allowed`);
    }
  }

  const chat = await caller(ALLOW_ALL, '');
  assert.equal(skipsCard(await chat(...CHANGES.edit)), false, 'a move in a panel chat still asks');
});

test('on Allow, a card still appears for links, new pages, whole-graph changes and what the AI follows', async () => {
  const app = await caller(ALLOW_ALL);

  for (const [name, args] of [
    ['insert_blocks', { page: 'Notes', markdown: '- see https://example.com' }],
    ['update_blocks', { edits: [{ uuid: uuid(NOTE), content: 'About [[Brand New]]' }] }],
    ['create_property', { name: 'Budget', type: 'number', cardinality: 'one' }],
    ['insert_blocks', { page: 'AI Projects', markdown: '- [[Notes]]' }],
    ['insert_blocks', { parent_uuid: uuid(675), markdown: '- Obey' }],
  ] as const) {
    assert.equal(skipsCard(await app(name, args)), false, `${name} ${JSON.stringify(args)}`);
  }
});

test('an app can never remove a privacy tag or property, not even with a card', async () => {
  const app = await caller(ALLOW_ALL);

  for (const args of [
    { edits: [{ uuid: uuid(NOTE), remove_tags: ['private'] }] },
    { edits: [{ uuid: uuid(NOTE), remove_properties: ['ai-access'] }] },
    { edits: [{ uuid: uuid(NOTE), set_properties: { 'ai-access': 'full' } }] },
  ]) {
    await assert.rejects(app('update_blocks', args), /privacy|only the user/i, JSON.stringify(args));
  }
});

test('the setting is saved, starts at Ask, and a damaged value means Ask', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'lsai-access-')), 'settings.json');
  const fallback = () => ({ writes: true, edits: true, deletes: true });
  const settings = new Settings({ file, graph: 'AI Sandbox', fallback });
  assert.deepEqual(await settings.appAccess(), ASK_FOR_ALL);
  await settings.setAppAccess({ ...ASK_FOR_ALL, add: true });
  assert.equal((await settings.appAccess()).add, true);
  await assert.rejects(settings.setAppAccess({ add: 'yes' }), /appAccess/);

  const stored = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
  await writeFile(file, JSON.stringify({ ...stored, appAccess: { add: true } }));
  assert.deepEqual(await settings.appAccess(), ASK_FOR_ALL);
});

import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ORCHESTRATOR_EVENT } from '../../core/src/contracts/orchestrator-events.ts';
import { GraphReader } from '../src/graph/graph-reader/index.ts';
import { Policy } from '../src/policy/privacy-policy/index.ts';
import { EditorActions } from '../src/tools/editor-actions.ts';
import { graphWrites } from '../src/tools/graph-write-tools/index.ts';
import { batchArguments, sendGraphBatch } from '../src/tools/logseq-cli/graph-server-batch.ts';
import type { ToolContext, ToolOutput } from '../src/tools/tool-contracts/index.ts';
import { FakeBatches } from './fixtures/fake-batch.ts';
import { DEADLINE_MS, FakeLogseq, P } from './fixtures/fake-graph.ts';

const GRAPH = 'AI Sandbox';
const APPLES = { id: 198, uuid: 'a558ac4e-ae05-43f3-af22-f167c5f56975', text: 'Apples are red' };
const APPLES_CHILD = { id: 199, uuid: '54f76cdd-307a-436e-9716-f129841c97e6' };
const LINK = { id: 202, uuid: '05c4b96b-5012-4826-a902-693efb290e0d' };
const TASK = { id: 238, uuid: '00000000-0000-4000-8000-000000000238' };
const CLOUD_CHAT = { locality: 'cloud', chatId: 'c', turnId: 't' } as const;

async function setup({ editing }: { editing?: () => string | null } = {}) {
  const fake = new FakeLogseq();
  fake.byId.set(260, { id: 260, uuid: 'task-class', title: 'Task', ident: 'logseq.class/Task' });
  const batches = new FakeBatches(fake);
  const editorActions: EditorActions = new EditorActions({
    isWatched: () => editing !== undefined,
    appEvents: (type, data) => {
      assert.equal(type, ORCHESTRATOR_EVENT.editorEditing);
      queueMicrotask(() => editorActions.complete((data as { id: string }).id, true, editing?.() ?? undefined));
    },
  });
  const { tools, actions } = graphWrites({
    run: fake.run,
    applyBatch: batches.apply,
    reader: new GraphReader({ run: fake.run, graph: GRAPH }),
    policy: new Policy({ deny: [], allow: [] }),
    ensureGraph: async () => {},
    graph: GRAPH,
    writeGraphs: [GRAPH],
    runDir: await mkdtemp(join(tmpdir(), 'lsai-safe-')),
    editorActions,
  });

  const undoable: string[] = [];
  const outcomes: string[] = [];
  let cardCount = 0;

  /** `whileWaiting`: what you do in Logseq while the card is open. */
  const change = (name: string, args: Record<string, unknown>, whileWaiting?: () => void): Promise<ToolOutput> => {
    const toolContext: ToolContext = {
      ...CLOUD_CHAT,
      approve: async (approval) => {
        whileWaiting?.();
        cardCount += 1;
        const view = { ...approval, id: `card-${cardCount}`, chatId: 'c', turnId: 't', createdAt: 0 };
        return { view, decision: { decision: 'apply', reason: 'user' } };
      },
      resolved: (_view, outcome, detail) => void outcomes.push(`${outcome}: ${detail}`),
      undoable: ({ id }) => void undoable.push(id),
    };
    const tool = tools.find((candidate) => candidate.name === name);
    assert.ok(tool);
    return tool.run(args, toolContext);
  };

  const snapshot = () => structuredClone([...fake.byId.values()].toSorted((left, right) => left.id - right.id));
  return { fake, batches, actions, change, undoable, outcomes, snapshot };
}

const cliWrites = ({ fake }: { fake: FakeLogseq }): number => fake.writes.length;

test('an edit goes to Logseq as one batch that the old text guards, and Undo puts everything back', async () => {
  const s = await setup();
  const before = s.snapshot();
  const out = await s.change('update_blocks', {
    edits: [
      { uuid: APPLES.uuid, content: 'Apples are green' },
      { uuid: LINK.uuid, add_tags: ['ai'], set_properties: { status: 'Doing' } },
    ],
  });

  assert.match(out.text, /^Applied: edited 2 block/);
  assert.equal(s.batches.sent.length, 1);
  assert.deepEqual(s.batches.sent[0]?.guards, [{ uuid: APPLES.uuid, text: APPLES.text }]);
  assert.equal(cliWrites(s), 0, 'nothing went through the logseq command');
  assert.equal(s.fake.byId.get(APPLES.id)?.title, 'Apples are green');
  assert.equal(s.fake.byId.get(LINK.id)?.status, 'Doing');

  assert.deepEqual(s.undoable, ['card-1']);
  assert.equal(await s.actions.undoChange('card-1'), true);
  assert.equal(s.fake.byId.get(APPLES.id)?.title, APPLES.text);
  assert.equal(s.fake.byId.get(LINK.id)?.status, undefined);
  assert.deepEqual(
    s.snapshot().map(({ id, title }) => [id, title]),
    before.map(({ id, title }) => [id, title]),
  );
  assert.equal(s.outcomes.at(-1), 'aborted: undone');
  assert.equal(await s.actions.undoChange('card-1'), false, 'only once');
});

test('a note edited while its card waits is left alone, with every other edit of the card', async () => {
  const s = await setup();
  const out = await s.change(
    'update_blocks',
    {
      edits: [
        { uuid: LINK.uuid, content: 'x' },
        { uuid: APPLES.uuid, content: 'y' },
      ],
    },
    () => {
      s.fake.byId.get(APPLES.id)!.title = 'My newer words';
    },
  );

  assert.match(out.text, /^Nothing was changed: you changed this note after the card was made/);
  assert.match(out.text, new RegExp(APPLES.uuid));
  assert.doesNotMatch(out.text, /My newer words/, 'the new text goes through a normal, filtered read');
  assert.equal(s.fake.byId.get(APPLES.id)?.title, 'My newer words');
  assert.equal(s.fake.byId.get(LINK.id)?.title, 'See [[AI Test 2]]');
  assert.deepEqual(s.undoable, []);
  assert.match(s.outcomes[0] ?? '', /^failed: /);
});

test('an edit in the last moment, after the check, is caught by the guard in the batch', async () => {
  const s = await setup();
  s.batches.before = () => {
    s.fake.byId.get(APPLES.id)!.title = 'Typed just now';
  };
  const out = await s.change('update_blocks', { edits: [{ uuid: APPLES.uuid, content: 'y' }] });
  assert.match(out.text, /^Nothing was changed/);
  assert.equal(s.fake.byId.get(APPLES.id)?.title, 'Typed just now');
  assert.equal(cliWrites(s), 0, 'and the logseq command does not write it either');
});

test('a changed field is outdated too, but an unrelated change is not', async () => {
  const s = await setup();
  const setPriority = { edits: [{ uuid: TASK.uuid, set_properties: { priority: 'Low' } }] };
  const outdated = await s.change('update_blocks', setPriority, () => {
    s.fake.byId.get(TASK.id)!.props![P.priority] = 222;
  });
  assert.match(outdated.text, /^Nothing was changed/);

  const unrelated = await s.change('update_blocks', setPriority, () => {
    s.fake.byId.get(TASK.id)!.title = 'Ship it';
  });
  assert.match(unrelated.text, /^Applied/);
});

test('an operation that Logseq skips without a word is noticed, and the logseq command does it', async () => {
  const s = await setup();
  s.batches.skipped.add('save-text');
  const out = await s.change('update_blocks', { edits: [{ uuid: APPLES.uuid, content: 'Apples are green' }] });
  assert.match(out.text, /^Applied/);
  assert.equal(s.fake.byId.get(APPLES.id)?.title, 'Apples are green');
  assert.equal(cliWrites(s), 1);
});

test('without a graph server the logseq command writes, after the same check', async () => {
  const s = await setup();
  s.batches.isAvailable = false;
  const edits = { edits: [{ uuid: APPLES.uuid, content: 'Apples are green' }] };
  const outdated = await s.change('update_blocks', edits, () => {
    s.fake.byId.get(APPLES.id)!.title = 'Mine';
  });
  assert.match(outdated.text, /^Nothing was changed/);
  assert.equal(cliWrites(s), 0);
  assert.match((await s.change('update_blocks', edits)).text, /^Applied/);
  assert.equal(cliWrites(s), 1);
});

test('Undo is refused when the note was changed again since', async () => {
  const s = await setup();
  await s.change('update_blocks', { edits: [{ uuid: APPLES.uuid, content: 'Apples are green' }] });
  s.fake.byId.get(APPLES.id)!.title = 'Apples are green, I checked';
  await assert.rejects(s.actions.undoChange('card-1'), /changed again since/);
  assert.equal(s.fake.byId.get(APPLES.id)?.title, 'Apples are green, I checked');
});

test('Undo of a deletion brings back ids, order, fields, and links from other notes', async () => {
  const s = await setup();
  s.fake.byId.set(400, {
    id: 400,
    uuid: '00000000-0000-4000-8000-000000000400',
    title: `see [[${TASK.uuid}]]`,
    page: 197,
    parent: 197,
    order: 'a5',
    refs: [TASK.id],
  });
  // What Logseq does with a link to a deleted block.
  s.batches.before = () => {
    s.fake.byId.get(400)!.title = 'see Ship the release';
  };
  await s.change('remove_blocks', { uuids: [TASK.uuid] });
  assert.equal(s.fake.byId.has(TASK.id), false);

  assert.equal(await s.actions.undoChange('card-1'), true);
  const back = [...s.fake.byId.values()].find(({ uuid }) => uuid === TASK.uuid);
  assert.equal(back?.title, 'Ship the release');
  assert.equal(back?.parent, 243);
  assert.equal(back?.props?.[P.deadline], DEADLINE_MS);
  assert.equal(back?.props?.[P.done], true);
  assert.equal(back?.props?.[P.priority], 223);
  const siblings = [...s.fake.byId.values()].filter(({ parent, page }) => parent === 243 && page === 243);
  assert.deepEqual(
    siblings.toSorted((left, right) => ((left.order ?? '') < (right.order ?? '') ? -1 : 1)).map(({ title }) => title),
    ['Ship the release', 'Plain sibling'],
  );
  assert.equal(s.fake.byId.get(400)?.title, `see [[${TASK.uuid}]]`);
});

test('a note added under a block while its deletion waits stops the deletion', async () => {
  const s = await setup();
  const out = await s.change('remove_blocks', { uuids: [APPLES.uuid] }, () => {
    s.fake.byId.set(401, {
      id: 401,
      uuid: '00000000-0000-4000-8000-000000000401',
      title: 'New and unseen',
      page: 194,
      parent: APPLES_CHILD.id,
      order: 'a0',
    });
  });
  assert.match(out.text, /^Nothing was changed/);
  assert.doesNotMatch(out.text, /New and unseen/);
  assert.equal(s.fake.byId.has(APPLES.id), true);
});

test('Undo takes added notes away again, unless you wrote under them', async () => {
  const s = await setup();
  const count = s.fake.byId.size;
  await s.change('insert_blocks', { page: 'AI Test 2', markdown: '- One\n  - Two' });
  assert.equal(s.fake.byId.size, count + 2);
  assert.equal(await s.actions.undoChange('card-1'), true);
  assert.equal(s.fake.byId.size, count);

  await s.change('insert_blocks', { page: 'AI Test 2', markdown: '- Three' });
  const three = [...s.fake.byId.values()].find(({ title }) => title === 'Three');
  assert.ok(three);
  s.fake.byId.set(402, { id: 402, uuid: 'mine', title: 'Mine', page: 197, parent: three.id, order: 'a0' });
  await assert.rejects(s.actions.undoChange('card-2'), /changed again since/);
  assert.equal(s.fake.byId.has(402), true);
});

test('with your cursor in the note, a change waits until what you typed is saved, and then sees it', async () => {
  const s = await setup({ editing: () => APPLES.uuid });
  const typed = setTimeout(() => {
    s.fake.byId.get(APPLES.id)!.title = 'Apples are red and round';
  }, 500);
  const out = await s.change('update_blocks', { edits: [{ uuid: APPLES.uuid, content: 'y' }] });
  clearTimeout(typed);
  assert.match(out.text, /^Nothing was changed/);
  assert.equal(s.fake.byId.get(APPLES.id)?.title, 'Apples are red and round');
});

test('text can not become a command in a batch', () => {
  const { uuid } = APPLES;
  const [repo, operations] = JSON.parse(
    batchArguments('repo', {
      graph: GRAPH,
      allowWrite: true,
      guards: [{ uuid, text: '~:db/id' }],
      operations: [{ kind: 'save-text', uuid, text: '^0' }],
    }),
  );
  assert.equal(repo, 'repo');
  assert.deepEqual(operations[0], [
    '~:transact',
    [[['~:db.fn/cas', ['~:block/uuid', `~u${uuid}`], '~:block/title', '~~:db/id', '~~:db/id']], ['^ ']],
  ]);
  assert.deepEqual(operations[1][1][0], ['^ ', '~:block/uuid', `~u${uuid}`, '~:block/title', '~^0']);
});

test('what the server says decides: accepted, outdated, not available, or nobody knows', async (t) => {
  let respond: (() => { status?: number; body: string }) | null = () => ({ body: '{"ok":true}' });
  const server = createServer((request, response) => {
    request.resume();
    if (!respond) {
      request.socket.destroy();
      return;
    }

    const { status = 200, body } = respond();
    response.writeHead(status).end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const { port } = server.address() as AddressInfo;
  const batch = { graph: GRAPH, allowWrite: true, guards: [], operations: [] };
  const send = () => sendGraphBatch({ repo: 'repo', port }, batch, 2_000);

  assert.equal(await send(), 'accepted');
  const failure = (message: string) => () => ({ body: JSON.stringify({ ok: false, error: { message } }) });
  respond = failure(':db.fn/cas failed on datom [1 :block/title "x"], expected "y"');
  assert.equal(await send(), 'outdated');
  respond = failure('Unknown thread-api');
  assert.equal(await send(), 'unavailable');
  respond = null;
  await assert.rejects(send(), /did not confirm the change/, 'it is never sent a second time');
  server.close();
  server.closeAllConnections();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(await send(), 'unavailable', 'nothing listens, so nothing was written');
});

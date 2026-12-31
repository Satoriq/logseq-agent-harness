import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { ContextItem } from '../../core/src/contracts/chat-records.ts';
import type { Locality } from '../../core/src/policy/privacy-policy.ts';
import { AttachedContext } from '../src/application/orchestrator-runtime/attached-context.ts';
import { ContentReview } from '../src/approvals/content-review/index.ts';
import { renderAttachedContextUpdates } from '../src/chats/context-renderer.ts';
import { GraphReader } from '../src/graph/graph-reader/index.ts';
import { AuditLog } from '../src/observability/audit-log/index.ts';
import { Policy } from '../src/policy/privacy-policy/index.ts';
import type { TurnInfo } from '../src/providers/provider-types.ts';
import { FakeLogseq } from './fixtures/fake-graph.ts';

/** Ids in the fake graph. */
const PAGE = 194;
const PRIVATE_TAG = 195;
const OTHER_PAGE = 197;
const APPLES = 198;
const PRIVATE_BLOCK = 200;
const NEVER_BLOCK = 205;

const NOTICE = 'Your privacy settings hide the open page from cloud models, so nothing from there is sent.';
const PRIVATE_WORDS = /AI Test|Apples|child block|secret|Local only|private/iu;

type Graph = ReturnType<typeof graphWith>;

function graphWith(privateIds: readonly number[]) {
  const logseq = new FakeLogseq();
  const setPrivate = (id: number, isPrivate: boolean): void => {
    const entity = logseq.byId.get(id);
    assert.ok(entity);
    entity.tags = isPrivate ? [PRIVATE_TAG] : [];
  };
  const item = (id: number, source: ContextItem['source'], text = true): ContextItem => ({
    ...{ uuid: logseq.byId.get(id)?.uuid as string, metadata: true, text },
    ...(source ? { source } : {}),
  });
  const dependencies = {
    reader: new GraphReader({ run: logseq.run, graph: 'AI Sandbox' }),
    policy: new Policy({ deny: [], allow: [] }),
    ensureGraph: async () => undefined,
    propertyMode: 'names' as const,
  };
  for (const id of privateIds) setPrivate(id, true);
  return { dependencies, item, setPrivate };
}

const render = ({ dependencies }: Graph, items: ContextItem[], locality: Locality = 'cloud') =>
  renderAttachedContextUpdates(dependencies, items, { locality, known: [] });

test('an open page that is #private gives a cloud model nothing, however it was attached', async () => {
  const graph = graphWith([PAGE]);
  for (const source of ['main', 'sidebar', 'pin', undefined] as const) {
    for (const text of [false, true]) {
      const item = graph.item(PAGE, source, text);
      const { output, withheld, updates } = await render(graph, [item]);
      assert.deepEqual([output.text, output.sentUuids, updates], ['', [], []], `${source}, full text ${text}`);
      assert.deepEqual(withheld, [item]);
    }
  }
});

test('a block added from a #private page is left out, and a #private block from any page', async () => {
  const onPrivatePage = graphWith([PAGE]);
  const block = onPrivatePage.item(APPLES, 'pin');
  const first = await render(onPrivatePage, [block]);
  assert.deepEqual([first.output.text, first.withheld], ['', [block]]);

  const normal = graphWith([]);
  const privateBlock = normal.item(PRIVATE_BLOCK, 'pin');
  const second = await render(normal, [privateBlock]);
  assert.deepEqual([second.output.text, second.withheld], ['', [privateBlock]]);
});

test('a model on this Mac gets the #private page, but never a note marked ai-access:: none', async () => {
  const graph = graphWith([PAGE]);
  const page = await render(graph, [graph.item(PAGE, 'main')], 'local');
  assert.match(page.output.text, /\[Current\] Page "AI Test" #private/);
  assert.match(page.output.text, /Apples are red/);
  assert.deepEqual(page.withheld, []);

  const never = graph.item(NEVER_BLOCK, 'pin');
  const block = await render(graph, [never], 'local');
  assert.deepEqual([block.output.text, block.withheld], ['', [never]]);
});

test('only a whole note that is hidden counts as left out: not its parts, and not one that is gone', async () => {
  const graph = graphWith([]);
  const page = await render(graph, [graph.item(PAGE, 'main')]);
  assert.match(page.output.text, /Apples are red/);
  assert.doesNotMatch(page.output.text, /This one is secret/);
  assert.ok(page.output.hiddenCount > 0);
  assert.deepEqual(page.withheld, []);

  const gone: ContextItem = { uuid: '00000000-0000-4000-8000-999999999999', metadata: true, text: true };
  assert.deepEqual((await render(graph, [gone])).withheld, []);
});

test('the other attached notes are still sent, without a word about the hidden one', async () => {
  const graph = graphWith([PAGE]);
  const hidden = graph.item(PAGE, 'main');
  const { output, withheld } = await render(graph, [hidden, graph.item(OTHER_PAGE, 'sidebar', false)]);
  assert.match(output.text, /^\[Sidebar\] Page "AI Test 2"/);
  assert.doesNotMatch(output.text, /Current|Apples|hidden|privacy/iu);
  assert.deepEqual(withheld, [hidden]);
});

async function chatWith(graph: Graph) {
  const auditFile = join(await mkdtemp(join(tmpdir(), 'lsai-withheld-')), 'audit.jsonl');
  const context = new AttachedContext({
    graph: graph.dependencies,
    review: new ContentReview({ words: async () => [] }),
    audit: new AuditLog(auditFile),
  });
  const notices: string[] = [];
  const send = (items: ContextItem[], turn: Partial<TurnInfo> = {}): Promise<string> =>
    context.render(items, {
      ...{ chatId: 'chat', turnId: 'turn', locality: 'cloud', providerId: 'claude', keepsContext: true },
      notice: (message) => void notices.push(message),
      ...turn,
    });
  /** What the user was told since the last call. */
  const heard = (): string[] => notices.splice(0);
  return { send, heard, auditFile };
}

test('the user hears once that the open page is left out, and the model hears nothing', async () => {
  const graph = graphWith([PAGE]);
  const { send, heard, auditFile } = await chatWith(graph);
  const page = [graph.item(PAGE, 'main', false)];

  assert.equal(await send(page), '');
  assert.deepEqual(heard(), [NOTICE]);
  assert.doesNotMatch(NOTICE, PRIVATE_WORDS, 'the notice is kept with the chat, so it names no note');

  assert.equal(await send(page), '');
  assert.deepEqual(heard(), [], 'not again for each message');

  await send(page, { providerId: 'codex' });
  assert.deepEqual(heard(), [NOTICE], 'another model is another recipient');
  await assert.rejects(readFile(auditFile, 'utf8'), { code: 'ENOENT' }, 'nothing was sent, so nothing is logged');
});

test('another hidden note, or the same one after it was sent, is news again', async () => {
  const graph = graphWith([PAGE, OTHER_PAGE]);
  const { send, heard } = await chatWith(graph);
  await send([graph.item(PAGE, 'main')]);
  heard();

  await send([graph.item(OTHER_PAGE, 'main')]);
  assert.deepEqual(heard(), [NOTICE]);

  graph.setPrivate(OTHER_PAGE, false);
  assert.match(await send([graph.item(OTHER_PAGE, 'main')]), /AI Test 2/);
  assert.deepEqual(heard(), []);

  graph.setPrivate(OTHER_PAGE, true);
  const text = await send([graph.item(OTHER_PAGE, 'main')]);
  assert.match(text, /no longer available/);
  assert.doesNotMatch(text, PRIVATE_WORDS);
  assert.deepEqual(heard(), [NOTICE]);
});

test('one notice names every kind of note that is left out, for the model that is asked', async () => {
  const graph = graphWith([PAGE, OTHER_PAGE]);
  const { send, heard } = await chatWith(graph);
  const pins = [graph.item(APPLES, 'pin'), graph.item(PRIVATE_BLOCK, undefined)];
  await send([graph.item(PAGE, 'main'), graph.item(OTHER_PAGE, 'sidebar'), ...pins]);
  assert.deepEqual(heard(), [
    'Your privacy settings hide the open page, a page in the right sidebar, and a note you added from cloud models, so nothing from there is sent.',
  ]);

  await send([graph.item(NEVER_BLOCK, 'pin')], { locality: 'local', providerId: 'ollama' });
  assert.deepEqual(heard(), [
    'Your privacy settings hide a note you added from local models, so nothing from there is sent.',
  ]);
});

test('a preview always says it and changes nothing; Kraken and a planner leave it to the agent that answers', async () => {
  const graph = graphWith([PAGE]);
  const { send, heard } = await chatWith(graph);
  const page = [graph.item(PAGE, 'main')];

  for (const mode of ['kraken', 'plan'] as const) await send(page, { mode });
  assert.deepEqual(heard(), []);

  await send(page, { preview: true });
  await send(page, { preview: true });
  assert.deepEqual(heard(), [NOTICE, NOTICE]);

  await send(page);
  assert.deepEqual(heard(), [NOTICE], 'the preview did not use up the notice');
  await send(page, { preview: true });
  assert.deepEqual(heard(), [NOTICE]);
});

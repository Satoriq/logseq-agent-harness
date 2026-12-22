import assert from 'node:assert/strict';
import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { ImageAttachment } from '../../core/src/contracts/chat-records.ts';
import type { GNode } from '../../core/src/graph/graph-entities.ts';
import { readTools } from '../src/tools/graph-read-tools.ts';
import { writeTools } from '../src/tools/graph-write-tools/index.ts';
import type { ToolContext } from '../src/tools/tool-contracts/index.ts';
import { DECISIONS, fullGraph, GARDEN, JOURNAL, PRIVATE_TAG, uuid } from './fixtures/project-graph.ts';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const DESIGN = 800;
const HIDDEN_DESIGN = 801;
const image = (name: string, bytes = PNG): ImageAttachment => ({
  ...{ type: 'image', name, mediaType: 'image/png', data: bytes.toString('base64') },
});

async function chatOfGarden(images: ImageAttachment[], decision: 'apply' | 'reject' = 'apply') {
  const graph = fullGraph();
  const { dependencies, logseq } = graph;
  const runDir = await mkdtemp(join(tmpdir(), 'lsai-images-'));
  const cards: { target: string; text: string; warnings: readonly string[] }[] = [];
  const tool = writeTools({
    ...dependencies,
    ...{ run: logseq.run, graph: 'AI Sandbox', writeGraphs: ['AI Sandbox'], runDir },
    aiTagEnabled: async () => false,
    chatImages: async () => images,
  }).find(({ name }) => name === 'save_image');
  assert.ok(tool);
  const context: ToolContext = {
    ...{ locality: 'cloud', homeProject: uuid(GARDEN), chatId: 'c' },
    approve: async (card) => {
      const text = 'text' in card.body ? card.body.text : '';
      cards.push({ target: card.target, text, warnings: card.warnings });
      return {
        view: { ...card, id: 'a', chatId: 'c', turnId: 't', createdAt: 0 },
        decision: { decision, reason: 'user' },
      };
    },
  };
  const save = async (args: Record<string, unknown>): Promise<string> => (await tool.run(args, context)).text;
  const find = (title: string) => [...logseq.byId.values()].find((block) => block.title === title);
  return { save, cards, find, runDir };
}

test('an image from the chat goes under "Designs", and the temporary file is gone afterwards', async () => {
  const { save, cards, find, runDir } = await chatOfGarden([image('old.png'), image('beds.png')]);
  assert.match(await save({ description: 'Plan of the beds\n- north on top' }), /^Applied: saved the image \[id:/);
  assert.match(cards[0]?.target ?? '', /beds\.png.* under "Designs" on page "Garden"/);
  assert.equal(cards[0]?.text, 'Plan of the beds - north on top');
  const saved = find('Plan of the beds - north on top');
  assert.equal(saved?.asset, 'png');
  assert.equal(saved?.parent, find('Designs')?.id);
  assert.deepEqual(await readdir(runDir), []);
  await save({ description: 'The old plan', image: 2 });
  assert.match(cards[1]?.target ?? '', /old\.png/);
});

test('without an image, without a click or with a link the user is asked or nothing is written', async () => {
  const none = await chatOfGarden([]);
  await assert.rejects(none.save({ description: 'x' }), /no such image/);
  const text = await chatOfGarden([image('fake.png', Buffer.from('hello'))]);
  await assert.rejects(text.save({ description: 'x' }), /can not be saved/);
  const refused = await chatOfGarden([image('a.png')], 'reject');
  await refused.save({ description: 'See https://example.test [[A new page]]' });
  assert.equal(refused.cards[0]?.warnings.length, 2);
  assert.equal(refused.find('Designs'), undefined);
});

test('a read sends images that are blocks or linked from one, never a hidden one or one outside the limit', async () => {
  const { put, garden, dependencies } = fullGraph();
  const asked: string[][] = [];
  garden(DESIGN, 'Plan of the beds', { parent: DECISIONS, order: 'c0', asset: 'png' });
  put(HIDDEN_DESIGN, 'Alarm codes', { page: JOURNAL, parent: JOURNAL, order: 'z7', asset: 'png', tags: [PRIVATE_TAG] });
  const refs = [DESIGN, HIDDEN_DESIGN];
  put(802, 'See both', { page: JOURNAL, parent: JOURNAL, order: 'z8', refs });
  const tool = readTools({
    ...dependencies,
    assetImages: async (nodes: readonly GNode[]) => {
      asked.push(nodes.filter((node) => node.assetType !== undefined).map((node) => node.title));
      return [{ data: '', mimeType: 'image/png' }];
    },
  }).find(({ name }) => name === 'get_block');
  assert.ok(tool);
  const read = (id: number, context: Partial<ToolContext> = {}) =>
    tool.run({ uuid: uuid(id) }, { locality: 'cloud', imageOutput: true, ...context });
  assert.equal((await read(DECISIONS)).images?.length, 1);
  await read(802);
  await read(802, { locality: 'local' });
  assert.deepEqual(asked, [['Plan of the beds'], ['Plan of the beds'], ['Plan of the beds', 'Alarm codes']]);
});

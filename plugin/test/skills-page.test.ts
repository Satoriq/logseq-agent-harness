import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { setImmediate as settle } from 'node:timers/promises';
import { SDK_DB_SCHEMA_QUERY } from '../../core/src/graph/sdk-graph-queries.ts';
import { instructionLines, makeSkillsPage } from '../src/app/logseq-skills.ts';
import { ensureSkillsPage } from '../src/app/skills-page.ts';

const PAGE = '00000000-0000-4000-8000-0000000000a1';
const SETTLE_ROUNDS = 50;

type FakeGraph = { hasPage: boolean; isDeleted: boolean; blocks: string[] };

/** The parts of Logseq that making the page uses, over one graph in memory. */
function fakeLogseq(graph: FakeGraph) {
  const calls: string[] = [];
  const settings: Record<string, unknown> = {};
  const page = { id: 1, uuid: PAGE, title: 'AI skills', name: 'ai skills' };
  const block = (title: string, index: number) => ({
    ...{ id: index + 2, uuid: `00000000-0000-4000-8000-0000000000b${index}`, title },
    ...{ order: `a${index}`, page: { id: 1 }, parent: { id: 1 } },
  });
  const fake = {
    settings,
    updateSettings: (changed: Record<string, unknown>) => void Object.assign(settings, changed),
    App: { getCurrentGraph: async () => ({ name: 'Notes' }) },
    DB: {
      datascriptQuery: async (query: string) => {
        if (query === SDK_DB_SCHEMA_QUERY) return [[1]];
        if (query.includes(':block/name ?name')) return graph.hasPage && !graph.isDeleted ? [[page]] : [];
        if (query.includes(':block/page ?pid')) return graph.blocks.map((title, index) => [block(title, index)]);
        return [];
      },
    },
    Editor: {
      getPage: async () => {
        if (graph.isDeleted) return { ...page, ':logseq.property/deleted-at': 1 };
        return graph.hasPage ? page : null;
      },
      createPage: async () => {
        calls.push('create');
        graph.hasPage = true;
        return page;
      },
      insertBatchBlock: async (_target: string, blocks: { content: string }[]) => {
        calls.push(`insert ${blocks.length}`);
        graph.blocks.push(...blocks.map(({ content }) => content));
        return [];
      },
    },
  };
  Object.assign(globalThis, { logseq: fake });
  return { calls, settings };
}

async function ensured(): Promise<void> {
  ensureSkillsPage();
  for (let round = 0; round < SETTLE_ROUNDS; round += 1) await settle();
}

afterEach(() => void Reflect.deleteProperty(globalThis, 'logseq'));

test('the page is made once per graph, with two examples', async () => {
  const graph = { hasPage: false, isDeleted: false, blocks: [] };
  const { calls, settings } = fakeLogseq(graph);
  await ensured();
  assert.deepEqual(calls, ['create', 'insert 2']);
  assert.deepEqual(settings.skillsPageGraphs, ['Notes']);

  graph.hasPage = false;
  await ensured();
  assert.deepEqual(calls, ['create', 'insert 2'], 'a page the user removed stays removed');
});

test('a page that exists, or is in the recycle bin, is left as it is', async () => {
  for (const isDeleted of [false, true]) {
    const { calls, settings } = fakeLogseq({ hasPage: true, isDeleted, blocks: ['Mine'] });
    await ensured();
    assert.deepEqual(calls, []);
    assert.deepEqual(settings.skillsPageGraphs, ['Notes']);
  }
});

test('making the page twice adds the examples once', async () => {
  const { calls } = fakeLogseq({ hasPage: false, isDeleted: false, blocks: [] });
  assert.equal(await makeSkillsPage(), PAGE);
  assert.equal(await makeSkillsPage(), PAGE);
  assert.deepEqual(calls, ['create', 'insert 2']);
});

test('a page that Logseq only showed late keeps its own skills alone', async () => {
  const { calls } = fakeLogseq({ hasPage: false, isDeleted: false, blocks: ['Mine'] });
  await makeSkillsPage();
  assert.deepEqual(calls, ['create']);
});

test('typed instructions become one block per line, without list marks', () => {
  assert.deepEqual(instructionLines('- First\n\n  * Second\nThird - with a dash\n'), [
    'First',
    'Second',
    'Third - with a dash',
  ]);
});

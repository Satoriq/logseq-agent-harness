import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { setImmediate as settle } from 'node:timers/promises';
import { SDK_DB_SCHEMA_QUERY } from '../../core/src/graph/sdk-graph-queries.ts';
import { BUNDLED_SKILLS, withBundledSkills } from '../../core/src/skills/bundled-skills.ts';
import { instructionLines, makeSkillsPage } from '../src/app/logseq-skills.ts';
import { ensureSkillsPage } from '../src/app/skills-page.ts';

const PAGE = '00000000-0000-4000-8000-0000000000a1';
const SETTLE_ROUNDS = 50;

type FakeBlock = string | [title: string, ...children: string[]];
type FakeGraph = { hasPage: boolean; isDeleted: boolean; blocks: FakeBlock[] };

const OLD_EXAMPLE: FakeBlock = [
  'Plain words\nRewrites a text so it is short and easy to read',
  'Rewrite the text in my message in short sentences and everyday words.',
  'Keep its language, meaning, names, numbers and links.',
  'Reply with the new text only.',
];
const CHILD_ID_STEP = 100;

/** The parts of Logseq that making the page uses, over one graph in memory. */
function fakeLogseq(graph: FakeGraph) {
  const calls: string[] = [];
  const settings: Record<string, unknown> = {};
  const page = { id: 1, uuid: PAGE, title: 'AI skills', name: 'ai skills' };
  const block = (title: string, id: number, parent: number) => ({
    ...{ id, uuid: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`, title },
    ...{ order: `a${String(id).padStart(6, '0')}`, page: { id: 1 }, parent: { id: parent } },
  });
  const pageBlocks = () =>
    graph.blocks.flatMap((entry, index) => {
      const [title, ...children] = typeof entry === 'string' ? [entry] : entry;
      const id = (index + 1) * CHILD_ID_STEP;
      return [block(title, id, 1), ...children.map((child, place) => block(child, id + place + 1, id))];
    });
  const fake = {
    settings,
    updateSettings: (changed: Record<string, unknown>) => void Object.assign(settings, changed),
    App: { getCurrentGraph: async () => ({ name: 'Notes' }) },
    DB: {
      datascriptQuery: async (query: string) => {
        if (query === SDK_DB_SCHEMA_QUERY) return [[1]];
        if (query.includes(':block/name ?name')) return graph.hasPage && !graph.isDeleted ? [[page]] : [];
        if (query.includes(':block/page ?pid')) return pageBlocks().map((entry) => [entry]);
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
      removeBlock: async (uuid: string) => {
        const index = Number(uuid.slice(-12)) / CHILD_ID_STEP - 1;
        calls.push(
          `remove ${
            pageBlocks()
              .find((entry) => entry.uuid === uuid)
              ?.title.split('\n')[0]
          }`,
        );
        graph.blocks.splice(index, 1);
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

test('the page is made once per graph, with the bundled skills', async () => {
  const graph: FakeGraph = { hasPage: false, isDeleted: false, blocks: [] };
  const { calls, settings } = fakeLogseq(graph);
  await ensured();
  assert.deepEqual(calls, ['create', 'insert 7']);
  assert.deepEqual(settings, { skillsPageGraphs: ['Notes'], defaultSkillGraphs: ['Notes'] });

  graph.blocks.splice(0, 1);
  await ensured();
  assert.deepEqual(calls, ['create', 'insert 7'], 'a skill the user removed stays removed');
});

test('a page from an earlier version gets the bundled skills, and only untouched examples go', async () => {
  const changed: FakeBlock = ['Meeting notes to tasks\nTurns rough meeting notes into decisions and tasks', 'Mine'];
  const graph: FakeGraph = { hasPage: true, isDeleted: false, blocks: [changed, OLD_EXAMPLE, 'My skill'] };
  const { calls, settings } = fakeLogseq(graph);
  settings.skillsPageGraphs = ['Notes'];
  await ensured();
  assert.deepEqual(calls, ['insert 6', 'remove Plain words'], 'a changed example is the user’s own skill');
  assert.deepEqual(graph.blocks.slice(0, 2), [changed, 'My skill']);
});

test('a page that was deleted is not made again', async () => {
  for (const graph of [
    { hasPage: true, isDeleted: true, blocks: [] },
    { hasPage: false, isDeleted: false, blocks: [] },
  ]) {
    const { calls, settings } = fakeLogseq(graph);
    settings.skillsPageGraphs = ['Notes'];
    await ensured();
    assert.deepEqual(calls, []);
    assert.deepEqual(settings.defaultSkillGraphs, ['Notes']);
  }
});

test('making the page twice adds the skills once', async () => {
  const { calls } = fakeLogseq({ hasPage: false, isDeleted: false, blocks: [] });
  assert.equal(await makeSkillsPage(), PAGE);
  assert.equal(await makeSkillsPage(), PAGE);
  assert.deepEqual(calls, ['create', 'insert 7']);
});

test('a page that Logseq only showed late keeps its own skills alone', async () => {
  const { calls } = fakeLogseq({ hasPage: false, isDeleted: false, blocks: ['Mine'] });
  await makeSkillsPage();
  assert.deepEqual(calls, ['create']);
});

test('the menu offers the bundled skills until they are on the page', () => {
  const skill = (name: string) => ({ uuid: name, name, description: '' });
  const names = (page: string[]) => withBundledSkills(page.map(skill)).map(({ name }) => name);
  assert.equal(names([]).length, BUNDLED_SKILLS.length);
  assert.equal(names(['MEETING notes to tasks', 'Mine']).length, BUNDLED_SKILLS.length + 1, 'not twice');
  assert.deepEqual(names(['Argument map', 'Mine']), ['Argument map', 'Mine'], 'the others were deleted there');
});

test('typed instructions become one block per line, without list marks', () => {
  assert.deepEqual(instructionLines('- First\n\n  * Second\nThird - with a dash\n'), [
    'First',
    'Second',
    'Third - with a dash',
  ]);
});

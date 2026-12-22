import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { ImageAttachment } from '../../core/src/contracts/chat-records.ts';
import { openProjectTool } from '../../core/src/projects/open-project.ts';
import { ProjectScopes } from '../../core/src/projects/project-scopes.ts';
import { readTools } from '../src/tools/graph-read-tools.ts';
import { InvestigationStore } from '../src/investigations/investigation-store.ts';
import { NoteSources } from '../src/rag/note-sources.ts';
import { ImportLedger } from '../src/tools/graph-write-tools/import-ledger.ts';
import { graphWrites } from '../src/tools/graph-write-tools/index.ts';
import type { ToolContext } from '../src/tools/tool-contracts/index.ts';
import { AI_ACCESS, P } from './fixtures/fake-graph.ts';
import { fullGraph, GARDEN, GOALS, JOURNAL, LIST, PEOPLE, PRIVATE_TAG, uuid } from './fixtures/project-graph.ts';
import type { ProjectGraph } from './fixtures/project-graph.ts';

/**
 * Words are planted in every place that the project code reads, and every tool is called. SECRET is hidden from
 * cloud models, NOBODY from all of them, and OUTSIDE is not in the project.
 */

const SECRET_PAGE = 3000;
const SECRET_TAG = 3001;
const NONE = 3002;
const PARENT = 3011;
const LINE = 3012;
const DIARY = 3010;
const FACTS = ['Why', 'Assumes', 'Source', 'Replaces', 'Recorded', 'From', 'Until', 'Review', 'Result', 'Confirmed'];
const WORDS = ['compost', 'SECRETpage', 'SECRETunder', 'NOBODY', 'OUTSIDE', 'garden'];
const PAGES = [
  'Garden',
  'People',
  'SECRETpage',
  'Diary of [[SECRETpage]]',
  'AI Projects',
  'Garden meetings',
  'Soil test',
];
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const IMAGE: ImageAttachment = { type: 'image', name: 'a.png', mediaType: 'image/png', data: PNG.toString('base64') };

/** Under every heading: a private line, one for nobody, and an open one that points at the private page everywhere. */
function plantUnder({ garden }: ProjectGraph, parent: number, first: number): void {
  const link = '[[SECRETpage]]';
  garden(first, `SECRETunder ${parent} compost`, { parent, order: 'a00', tags: [PRIVATE_TAG] });
  garden(first + 1, `NOBODY ${parent} compost`, { parent, order: 'a01', props: { [AI_ACCESS]: NONE } });
  garden(first + 2, `compost with ${link} and [[${uuid(SECRET_PAGE)}]]`, {
    ...{ parent, order: 'a02', refs: [SECRET_PAGE], tags: [SECRET_TAG], props: { [P.project]: SECRET_PAGE } },
  });
  FACTS.forEach((fact, index) => {
    const place = { parent: first + 2, order: `a1${index}`, refs: [SECRET_PAGE] };
    garden(first + 3 + index, `${fact}: ${link}`, place);
  });
}

function planted(): ProjectGraph {
  const graph = fullGraph();
  const { page, put, garden, logseq } = graph;
  const priv = { tags: [PRIVATE_TAG] };
  page(SECRET_PAGE, 'SECRETpage', priv);
  page(SECRET_TAG, 'SECRETtag', { ...priv, ident: 'user.class/secret-tag' });
  put(NONE, 'none', { page: GARDEN, parent: GARDEN, order: 'a0', createdFromProperty: 196 });
  put(3003, 'SECRETpage compost', { page: SECRET_PAGE, parent: SECRET_PAGE, order: 'a0' });
  put(3004, `[[${uuid(SECRET_PAGE)}]]`, { page: LIST, parent: LIST, order: 'b0', refs: [SECRET_PAGE] });
  page(DIARY, 'Diary of [[SECRETpage]]', { refs: [SECRET_PAGE] });
  put(PARENT, 'OUTSIDE talk with [[SECRETpage]]', { page: DIARY, parent: DIARY, order: 'a0', refs: [SECRET_PAGE] });
  const line = { page: DIARY, parent: PARENT, order: 'a0', refs: [GARDEN, SECRET_PAGE] };
  put(LINE, `compost for [[${uuid(GARDEN)}]] by [[SECRETpage]]`, line);
  put(3013, 'SECRETunder a line', { page: DIARY, parent: LINE, order: 'a0', ...priv });
  put(3014, 'OUTSIDE compost', { page: PEOPLE, parent: PEOPLE, order: 'c0', status: 'Todo' });
  ['Sub-projects', 'Notes', 'Experiments and results', 'Investigations', 'Meetings', 'Designs'].forEach(
    (title, index) => garden(3100 + index, title, { parent: GARDEN, order: `c${index}` }),
  );
  const headings = [...logseq.byId.values()].filter(
    ({ id, parent, title }) => parent === GARDEN && id !== NONE && title,
  );
  headings.forEach(({ id }, index) => plantUnder(graph, id, 4000 + index * 100));
  const yesterday = Date.now() - 86_400_000;
  for (const node of logseq.byId.values()) if (node.id >= SECRET_PAGE) Object.assign(node, { created: yesterday });
  return graph;
}

type Reader = Pick<ToolContext, 'locality' | 'client'> & { isLimited?: boolean };

async function toolsFor({ isLimited, ...reader }: Reader, graph = planted()) {
  const { dependencies, logseq } = graph;
  const dir = await mkdtemp(join(tmpdir(), 'lsai-leaks-'));
  const { tools } = graphWrites({
    ...dependencies,
    ...{ run: logseq.run, graph: 'AI Sandbox', writeGraphs: ['AI Sandbox'], runDir: dir },
    investigations: new InvestigationStore(await mkdtemp(join(dir, 'investigations-'))),
    imports: new ImportLedger(join(dir, 'imports.json')),
    aiTagEnabled: async () => false,
    chatImages: async () => [IMAGE],
  });
  const all = [openProjectTool(dependencies), ...readTools(dependencies), ...tools];
  const project = isLimited
    ? new ProjectScopes(dependencies).access({ uuid: uuid(GARDEN), locality: 'cloud' }, true)
    : undefined;
  const targets: string[] = [];
  const context: ToolContext = {
    ...{ ...reader, homeProject: uuid(GARDEN), chatId: 'c', project },
    approve: async (card) => {
      targets.push(card.target);
      const view = { ...card, id: 'a', chatId: 'c', turnId: 't', createdAt: 0 };
      return { view, decision: { decision: 'apply', reason: 'user' } };
    },
  };
  /** What the model gets: the text or the error. */
  const call = async (name: string, args: Record<string, unknown>): Promise<string> => {
    const tool = all.find((candidate) => candidate.name === name);
    assert.ok(tool, name);
    return tool.run(args, context).then(
      ({ text }) => text,
      ({ message }: Error) => message,
    );
  };
  const search = async (): Promise<string> => {
    const refs = [...logseq.byId.values()].filter(({ page }) => page).map(({ id }) => ({ uuid: uuid(id), ordinal: 0 }));
    const texts = refs.map((ref) => new NoteSources(dependencies).render([ref], { ...reader, project }));
    return (await Promise.all(texts)).map(({ text }) => text).join('\n');
  };
  const find = (title: string) => [...logseq.byId.values()].find((node) => node.title === title);
  return { ...graph, call, search, find, targets, blocks: () => [...logseq.byId.values()] };
}

function calls(ids: readonly string[]): [string, Record<string, unknown>][] {
  const shown = { properties: true, include_ids: true };
  const parts = ['Goals', 'Decisions', 'Open questions', 'Notes', 'Investigations', 'Meetings', 'Nothing like it'];
  return [
    ...[{}, ...parts.map((part) => ({ part })), { as_of: '2099-01-01' }].map((args) => ['open_project', args] as const),
    ...PAGES.flatMap((title) => ['get_page', 'get_backlinks'].map((name) => [name, { title, ...shown }] as const)),
    ['get_pages', { titles: PAGES, backlinks: true, ...shown }],
    ...ids.map((id) => ['get_block', { uuid: id, ...shown }] as const),
    ...WORDS.flatMap((query) => ['search_blocks', 'search_pages'].map((name) => [name, { query, ...shown }] as const)),
    ...['list_nodes', 'list_pages', 'list_tasks', 'list_yesterday_blocks'].map(
      (name) => [name, { limit: 50 }] as const,
    ),
    ['find_by_property', { name: 'project' }],
  ].map(([name, args]) => [name as string, args as Record<string, unknown>]);
}

/** The words the model typed itself come back in "No page named …", so only other ones count. */
function leaked(text: string, asked: unknown, words: RegExp): string[] {
  const typed = JSON.stringify(asked);
  return text.split('\n').filter((line) => (line.match(words) ?? []).some((word) => !typed.includes(word)));
}

async function sweep(reader: Reader, words: RegExp): Promise<string[]> {
  const kit = await toolsFor(reader);
  const { call, search } = kit;
  const ids = kit.blocks().filter(({ id }) => id >= 600);
  const found = leaked(await search(), '', words);

  for (const [name, args] of calls(ids.map(({ id }) => uuid(id))))
    found.push(...leaked(await call(name, args), args, words));

  for (const word of WORDS) {
    const started = await call('start_investigation', { question: 'q', words: word });
    const id = /\[id:([^\]]+)/u.exec(started)?.[1];
    found.push(
      ...leaked(started, word, words),
      ...(id ? leaked(await call('next_notes', { investigation: id }), word, words) : []),
    );
  }

  return found;
}

test('no tool gives a model a word that is hidden from it, or a limited app one from outside', async () => {
  assert.deepEqual(await sweep({ locality: 'cloud' }, /SECRET\w*|NOBODY/gu), []);
  assert.deepEqual(await sweep({ locality: 'local' }, /NOBODY/gu), []);
  const app = { locality: 'cloud', client: 'claude-code' } as const;
  assert.deepEqual(await sweep({ ...app, isLimited: true }, /SECRET\w*|NOBODY|OUTSIDE/gu), []);
  // The same words do come out where they may, so an empty list means something.
  assert.ok((await sweep({ locality: 'local' }, /SECRET\w*/gu)).length > 100);
  assert.ok((await sweep(app, /OUTSIDE/gu)).length > 3);
});

test('an investigation is not found by the name of a hidden page', async () => {
  const { call, garden, page } = await toolsFor({ locality: 'cloud' }, fullGraph());
  page(950, 'Oksana', { tags: [PRIVATE_TAG] });
  garden(951, 'Ask [[Oksana]] first', { parent: GARDEN, order: 'c1', refs: [950] });
  const ask = (words: string): Promise<string> => call('start_investigation', { question: 'q', words });
  assert.equal(await ask('oksana'), await ask('nobody'));
  assert.match(await ask('first'), /over 1 note/);
});

test('a project that became private is not named to a model', async () => {
  for (const isLimited of [true, false]) {
    const { call, page } = await toolsFor({ locality: 'cloud', client: 'claude-code', isLimited });
    page(GARDEN, 'Garden of Oksana', { tags: [PRIVATE_TAG] });
    for (const [name, args] of [
      ['open_project', {}],
      ['search_blocks', { query: 'compost' }],
      ['insert_blocks', { page: 'Garden', markdown: '- x' }],
      ['record_in_project', { kind: 'idea', text: 'x' }],
    ] as const) {
      assert.doesNotMatch(await call(name, args), /Oksana/, name);
    }
  }
});

test('a record does not take the date from a hidden line or a hidden journal', async () => {
  const graph = fullGraph();
  graph.put(960, 'Date: 2026-04-01', { page: 701, parent: 711, order: 'a0', tags: [PRIVATE_TAG] });
  const { call, blocks, logseq } = await toolsFor({ locality: 'cloud' }, graph);
  const recorded = () => blocks().filter(({ title }) => title.startsWith('Recorded: ')).length;
  await call('record_in_project', { kind: 'decision', text: 'One', source: uuid(711) });
  assert.equal(recorded(), 0);
  Object.assign(logseq.byId.get(960)!, { tags: [] });
  await call('record_in_project', { kind: 'decision', text: 'Two', source: uuid(711) });
  assert.equal(recorded(), 1);
  await call('record_in_project', { kind: 'decision', text: 'Three', source: uuid(720) });
  assert.equal(recorded(), 2, `the day of page ${JOURNAL}`);
});

test('what a local model saves in a project is marked in the command that writes it', async () => {
  const local = await toolsFor({ locality: 'local' }, fullGraph());
  await local.call('record_in_project', { kind: 'decision', text: 'Buyer is Oksana', why: 'She asked' });
  assert.ok(local.find('Buyer is Oksana')?.props?.[AI_ACCESS]);
  await local.call('save_image', { description: 'Plan for Oksana' });
  const [box, image] = local.blocks().filter(({ title }) => title === 'Plan for Oksana');
  assert.ok(box?.props?.[AI_ACCESS]);
  assert.deepEqual([image?.asset, image?.parent], ['png', box?.id]);
  assert.ok(local.targets.every((target) => target.endsWith(', for local models only')));
  const cloud = await toolsFor({ locality: 'cloud' }, local);
  assert.doesNotMatch(await cloud.call('open_project', {}), /Oksana/);
  await cloud.call('record_in_project', { kind: 'decision', text: 'No peat at all' });
  assert.equal(cloud.find('No peat at all')?.props, undefined);
});

test('what a local model adds to a project is marked too, wherever it goes on the page, also without a card', async () => {
  const local = await toolsFor({ locality: 'local' }, fullGraph());
  const before = local.logseq.writes.length;
  for (const [name, args] of [
    ['create_task', { content: 'Call Oksana' }],
    ['create_task', { content: 'Pay Oksana', page: 'Garden' }],
    ['insert_blocks', { markdown: '- Oksana came\n  - Oksana left' }],
    ['insert_blocks', { page: 'Garden', markdown: '- Oksana again' }],
    ['insert_blocks', { parent_uuid: uuid(GOALS), position: 'after', markdown: '- Oksana beside' }],
  ] as const) {
    assert.match(await local.call(name, args), /^Applied/, name);
    assert.match(local.targets.at(-1) ?? '', /for local models only$/);
  }

  const written = local.logseq.writes.slice(before).map((write) => JSON.stringify(write));
  const withText = written.filter((write) => /Oksana|blocks-file/.test(write));
  assert.equal(withText.length, 5);
  assert.ok(
    withText.every((write) => write.includes('update-properties')),
    'marked by the command that writes it',
  );
  assert.equal(local.find('Call Oksana')?.status, 'Todo');
  const cloud = await toolsFor({ locality: 'cloud' }, local);
  for (const args of [{}, { part: 'Tasks' }, { part: 'Notes' }])
    assert.doesNotMatch(await cloud.call('open_project', args), /Oksana/);

  await local.call('insert_blocks', { page: 'People', markdown: '- On another page' });
  assert.equal(local.find('On another page')?.props, undefined);
  await cloud.call('create_task', { content: 'Buy string' });
  assert.equal(cloud.find('Buy string')?.props, undefined);
});

test('two ways to write one page name are the same page, so an app cannot list an old page as a new one', async () => {
  const { call, page } = await toolsFor({ locality: 'cloud', client: 'claude-code', isLimited: true });
  page(990, 'Caf\u00E9');
  assert.match(await call('create_page', { title: 'Cafe\u0301' }), /can't be created/);
});

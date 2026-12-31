import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseOrchestratorEvent } from '../../core/src/contracts/orchestrator-event-parser.ts';
import { lineUuids, readMembers } from '../../core/src/projects/project-members.ts';
import type { ProjectMembers } from '../../core/src/projects/project-members.ts';
import { ProjectScopes } from '../../core/src/projects/project-scopes.ts';
import { readTools } from '../../core/src/tools/graph-read-tools.ts';
import { scopedQuestion, splitQuestion } from '../../core/src/tools/search-scope.ts';
import type { ToolContext } from '../../core/src/contracts/tool.ts';
import { searchLimitsOf } from '../src/chats/turn-runner/read-limits.ts';
import { ChatProjects } from '../src/chats/turn-runner/chat-project.ts';
import { NoteSources } from '../src/rag/note-sources.ts';
import { PanelNoteSearch, searchKnowledgeTool } from '../src/rag/panel-note-search.ts';
import {
  CAR,
  DAY_LINE,
  fullGraph,
  GARDEN,
  JOURNAL,
  MEETINGS,
  PEOPLE,
  projectGraph,
  SOIL,
  uuid,
} from './fixtures/project-graph.ts';
import type { ProjectGraph } from './fixtures/project-graph.ts';

const members = ({ dependencies }: ProjectGraph, locality: 'cloud' | 'local' = 'cloud', id = GARDEN) =>
  readMembers(dependencies, { uuid: uuid(id), locality });

async function memberIds({ reader }: ProjectGraph, found: ProjectMembers, ids: number[]): Promise<number[]> {
  return (await reader.byIds(ids)).filter((node) => found.has(node)).map(({ id }) => id);
}

test('a project has its page, pages inside it, listed pages and single lines that link to it', async () => {
  const graph = fullGraph();
  const found = await members(graph);
  assert.deepEqual([...found.sets.pageIds].sort(), [GARDEN, SOIL, MEETINGS]);
  assert.deepEqual([...found.sets.lineIds], [DAY_LINE]);
  assert.deepEqual(
    await memberIds(graph, found, [GARDEN, 621, 710, 711, 712, DAY_LINE, 721, 722, JOURNAL, PEOPLE, CAR]),
    [GARDEN, 621, 710, 711, DAY_LINE, 721],
    'a page that its text only mentions stays out, and so does the rest of that day',
  );
  assert.deepEqual([...(await lineUuids(graph.reader, found))].sort(), [uuid(DAY_LINE), uuid(721)]);
});

test('a page made inside the project a moment ago belongs to it before the next read', async () => {
  const graph = fullGraph();
  const found = await members(graph);
  graph.page(750, 'New inner page', { parent: GARDEN });
  graph.put(751, 'fresh', { page: 750, parent: 750, order: 'a0' });
  assert.deepEqual(await memberIds(graph, found, [750, 751]), [750, 751]);
});

test('sub-projects add their notes three levels deep and once each, even when they name each other', async () => {
  const graph = fullGraph();
  const ids = [CAR, 760, 761, 762];
  for (const [index, id] of ids.entries()) {
    if (index > 0) {
      graph.page(id, `Level ${index + 1}`);
      graph.line(770 + index, `b${index}`, { to: id });
    }
    const parentPage = index === 0 ? GARDEN : (ids[index - 1] as number);
    graph.put(780 + index, 'Sub-projects', { page: parentPage, parent: parentPage, order: 'c0' });
    graph.put(785 + index, `[[${uuid(id)}]]`, {
      ...{ page: parentPage, parent: 780 + index, order: 'a0', refs: [id] },
    });
  }
  graph.put(790, 'Sub-projects', { page: CAR, parent: CAR, order: 'd0' });
  graph.put(791, `[[${uuid(GARDEN)}]]`, { page: CAR, parent: 790, order: 'a0', refs: [GARDEN] });
  assert.deepEqual([...(await members(graph)).sets.projectIds], [GARDEN, CAR, 760, 761]);
  const car = await members(graph, 'cloud', 760);
  assert.deepEqual([...car.sets.lineIds], [], 'a line in the "Sub-projects" of another project is no note about it');
});

test('what a cloud model may not see adds nothing, and a hidden project is refused', async () => {
  const graph = fullGraph();
  const secret = { tags: [195] };
  Object.assign(graph.logseq.byId.get(DAY_LINE) as object, secret);
  Object.assign(graph.logseq.byId.get(731) as object, secret);
  assert.deepEqual([...(await members(graph)).sets.pageIds].sort(), [GARDEN, MEETINGS]);
  assert.deepEqual([...(await members(graph)).sets.lineIds], []);
  assert.deepEqual([...(await members(graph, 'local')).sets.lineIds], [DAY_LINE]);
  Object.assign(graph.logseq.byId.get(GARDEN) as object, secret);
  await assert.rejects(members(graph), /Your privacy settings hide the project/u);
});

const chatContext = (graph: ProjectGraph, isLimit = false): ToolContext => ({
  locality: 'cloud',
  project: new ProjectScopes(graph.dependencies).access({ uuid: uuid(GARDEN), locality: 'cloud' }, isLimit),
});

async function call(graph: ProjectGraph, name: string, args: Record<string, unknown>, isLimit = false) {
  const tool = readTools(graph.dependencies).find((candidate) => candidate.name === name);
  assert.ok(tool);
  return (await tool.run(args, chatContext(graph, isLimit))).text;
}

test('search tools that are kept to a project find only its notes, and an empty result says what was searched', async () => {
  const graph = fullGraph();
  const text = await call(graph, 'search_blocks', { query: 'compost' });
  for (const found of ['compost with Ann', 'compost is acid', 'compost arrived']) assert.match(text, new RegExp(found));
  assert.doesNotMatch(text, /compost at work|compost price/u);
  assert.match(await call(graph, 'search_blocks', { query: 'at work' }), /Only the notes of one project/u);
  assert.doesNotMatch(await call(graph, 'search_pages', { query: 'e' }), /People/u);
  assert.match(await call(graph, 'get_page', { title: 'People' }), /compost at work/u, 'other notes can be opened');
});

test('a connection that is limited to its project opens nothing outside it', async () => {
  const graph = fullGraph();
  assert.match(await call(graph, 'get_page', { title: 'People' }, true), /No page/u);
  assert.match(await call(graph, 'get_page', { title: 'Nov 3rd, 2026' }, true), /No page/u);
  assert.match(await call(graph, 'get_block', { uuid: uuid(722) }, true), /No block/u);
  assert.match(await call(graph, 'get_block', { uuid: uuid(721) }, true), /compost arrived/u);
  assert.match(
    await call(graph, 'get_page', { title: 'Garden' }, true),
    /Ask \[\[People\]\]/u,
    'a link keeps its title',
  );
  assert.match(await call(graph, 'get_backlinks', { title: 'People' }, true), /No page/u);
});

test('a chat of a project searches all notes, and an unattended job stays in its project', () => {
  const graph = fullGraph();
  const projects = new ChatProjects({ graph: graph.dependencies, audit: { record: async () => {} } });
  const project = uuid(GARDEN);
  const limits = searchLimitsOf({ text: 'compost', project }, 'cloud', projects);
  assert.equal(limits.project, undefined);
  assert.equal(limits.homeProject, project, 'new notes still go to the project');
  for (const mode of ['job', 'report'] as const) {
    assert.equal(searchLimitsOf({ text: 'compost', project, mode }, 'cloud', projects).project?.uuid, project);
  }
});

test('a message from before this default still opens without its header', () => {
  const text = '[Note search: tasks, created any to any, outside the project too]\ncompost';
  assert.deepEqual(splitQuestion(text), {
    query: 'compost',
    scope: { source: 'tasks', date: 'created', from: '', to: '' },
  });
});

test('a tab can filter searches by a different project without changing its home', () => {
  const graph = fullGraph();
  const projects = new ChatProjects({ graph: graph.dependencies, audit: { record: async () => {} } });
  const scope = { source: 'tasks', date: 'created', from: '', to: '', project: uuid(GARDEN) } as const;
  const text = scopedQuestion('compost', scope);
  assert.deepEqual(splitQuestion(text), { query: 'compost', scope });
  const limits = searchLimitsOf({ text, project: uuid(CAR) }, 'cloud', projects);
  assert.equal(limits.homeProject, uuid(CAR));
  assert.equal(limits.project?.uuid, uuid(GARDEN));
  assert.equal(searchLimitsOf({ text }, 'cloud', projects).project?.uuid, uuid(GARDEN));
});

test('note search gets the project, and a note outside it is dropped whatever the panel answers', async () => {
  const graph = fullGraph();
  const search = new PanelNoteSearch({ panelWatching: () => true, graph: () => 'AI Sandbox' });
  const tool = searchKnowledgeTool(search, new NoteSources(graph.dependencies));
  const requests: unknown[] = [];
  const emit: ToolContext['emit'] = (type, data) => {
    const event = parseOrchestratorEvent({ seq: 1, ts: 1, epoch: 'e', type, data });
    assert.equal(event?.type, 'notes.search');
    requests.push(event?.data);
    const refs = [712, 710].map((id) => ({ uuid: uuid(id), ordinal: 0 }));
    queueMicrotask(() => search.complete((data as { id: string }).id, { refs }));
  };
  const { text } = await tool.run({ query: 'compost' }, { ...chatContext(graph), chatId: 'c', emit });
  assert.match(text, /compost with Ann/u);
  assert.doesNotMatch(text, /at work/u);
  assert.equal((requests[0] as { project?: string }).project, uuid(GARDEN));
});

test('members are kept for one answer, and read again for other privacy rules', async () => {
  const graph = fullGraph();
  let now = 0;
  const scopes = new ProjectScopes(graph.dependencies, () => now);
  const project = { uuid: uuid(GARDEN), locality: 'cloud' } as const;
  const first = await scopes.members(project);
  assert.equal(await scopes.members(project), first);
  assert.notEqual(await scopes.members({ ...project, locality: 'local' }), first);
  now = 60_000;
  assert.notEqual(await scopes.members(project), first);
});

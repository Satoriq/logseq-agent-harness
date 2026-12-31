import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultModelFrom } from '../../core/src/contracts/default-model.ts';
import { isJobTask } from '../../core/src/jobs/task-jobs.ts';
import { readAnswer, taskResult } from '../src/automation/jobs/task-jobs/task-answer.ts';
import { taskEvent } from '../src/automation/jobs/task-jobs/task-events.ts';
import { TASK_NOTE, taskRequest } from '../src/automation/jobs/task-jobs/task-jobs-constants.ts';
import {
  abandonedSteps,
  countLeft,
  isOpenStep,
  readTaskTree,
  visibleSteps,
} from '../src/automation/jobs/task-jobs/task-tree.ts';
import { GraphReader } from '../src/graph/graph-reader/index.ts';
import { Policy } from '../src/policy/privacy-policy/index.ts';
import { AI_ACCESS, FakeLogseq, type E } from './fixtures/fake-graph.ts';

const ROOT = '00000000-0000-4000-8000-000000000901';

function graph() {
  const fake = new FakeLogseq();
  const add = (id: number, parent: number, patch: Partial<E> = {}): E => {
    const uuid = `00000000-0000-4000-8000-000000000${id}`;
    const entity = { ...{ id, uuid, title: `Block ${id}`, page: 197, parent, order: `b${id}` }, ...patch };
    fake.byId.set(id, entity);
    return entity;
  };
  fake.byId.set(260, { id: 260, uuid: 'task-class', title: 'Task', ident: 'logseq.class/Task' });
  fake.byId.set(261, { id: 261, uuid: 'job-tag', title: 'Job', ident: 'user.class/Job-abc' });
  add(901, 197, { status: 'Doing', tags: [261] });
  return { fake, add, reader: new GraphReader({ run: fake.run, graph: 'AI Sandbox' }) };
}

test('a job is a task with the tag, however the tag is written; a page or a note without a status is not', async () => {
  const { add, reader } = graph();
  add(902, 197, { tags: [261] });
  add(903, 197, { status: 'Todo' });
  const nodes = await reader.byUuids([ROOT, ...[902, 903].map((id) => `00000000-0000-4000-8000-000000000${id}`)]);
  assert.deepEqual(
    nodes.filter(isJobTask).map(({ id }) => id),
    [901],
  );
});

test('subtasks at any depth belong to the job, in the order of the page, and only those a model may see reach it', async () => {
  const { add, reader } = graph();
  add(910, 901, { status: 'Todo', order: 'c' });
  add(911, 901, { order: 'a' });
  add(912, 911, { status: 'Done' });
  add(913, 910, { status: 'Todo' });
  add(914, 901, { status: 'Todo', order: 'd', props: { [AI_ACCESS]: 203 } });
  add(915, 197, { status: 'Todo' });
  const tree = await readTaskTree(reader, ROOT);
  assert.ok(tree);
  assert.deepEqual(
    tree.steps.map(({ id }) => id),
    [912, 910, 913, 914],
  );

  const policy = new Policy({ deny: [], allow: [] });
  assert.deepEqual(
    visibleSteps(tree, policy, 'cloud').map(({ id }) => id),
    [912, 910, 913],
  );
  assert.equal(visibleSteps(tree, policy, 'local').length, 4);
  assert.deepEqual(countLeft(tree.steps), { open: 3, forUser: 0 });
  assert.deepEqual(
    tree.steps.filter(isOpenStep).map(({ id }) => id),
    [910, 913, 914],
  );
  assert.equal(await readTaskTree(reader, '00000000-0000-4000-8000-000000000999'), null);
});

test('after a stop only the subtasks that this run began are put back', async () => {
  const { fake, add, reader } = graph();
  add(910, 901, { status: 'Doing' });
  add(911, 901, { status: 'Todo' });
  const before = await readTaskTree(reader, ROOT);
  fake.byId.get(911)!.status = 'Doing';
  const after = await readTaskTree(reader, ROOT);
  assert.ok(before && after);
  assert.deepEqual(
    abandonedSteps(before, after).map(({ id }) => id),
    [911],
  );
});

test('Doing starts a task once; leaving it stops the run, and what the AI does counts for nothing', () => {
  const idle = { isRunning: false, isByAi: false };
  const running = { isRunning: true, isByAi: false };
  assert.equal(taskEvent({ ...idle, before: 'Todo', status: 'Doing' }), 'start');
  assert.equal(taskEvent({ ...idle, before: undefined, status: 'Doing' }), 'start', 'tagged and set in one go');
  assert.equal(taskEvent({ ...idle, before: 'Doing', status: 'Doing' }), null, 'only its text changed');
  assert.equal(taskEvent({ ...idle, before: 'Todo', status: 'Doing', isByAi: true }), null);
  assert.equal(taskEvent({ ...idle, before: 'Doing', status: 'Todo' }), 'cancel');
  for (const status of ['Todo', 'Backlog', 'Done', 'Canceled']) {
    assert.equal(taskEvent({ ...running, before: 'Doing', status }), 'stop', status);
  }
  assert.equal(taskEvent({ ...running, before: 'In Review', status: 'Doing' }), null);
});

test('a task is done only when nothing is left for the user', () => {
  const nothing = { open: 0, forUser: 0, hidden: 0 };
  assert.deepEqual(taskResult(false, nothing), { status: 'Done' });
  assert.deepEqual(taskResult(true, nothing), { status: 'In Review', note: TASK_NOTE.forUser });
  assert.equal(taskResult(false, { ...nothing, forUser: 1 }).status, 'In Review');
  const left = taskResult(false, { open: 2, forUser: 0, hidden: 1 });
  assert.equal(left.status, 'In Review');
  assert.match(left.note ?? '', /hide 1 subtask .* 2 subtasks are still open/);

  assert.deepEqual(readAnswer('**NEEDS_USER**: call the bank'), { text: 'call the bank', needsUser: true });
  assert.deepEqual(readAnswer('NEEDS_USER\nWhich one?'), { text: 'Which one?', needsUser: true });
  assert.deepEqual(readAnswer('All done.'), { text: 'All done.', needsUser: false });
});

test('the request asks for progress only when there are subtasks', () => {
  assert.match(taskRequest('- Trip', 2, ['ai', 'робот']), /<task>\n- Trip\n<\/task>[\s\S]*update_plan/);
  assert.doesNotMatch(taskRequest('- Trip', 0, ['ai']), /update_plan/);
});

test('the default model is the one the panel shared, and a new chat’s own one without it', () => {
  assert.deepEqual(defaultModelFrom({}), { provider: 'claude', model: 'opus', effort: 'auto' });
  assert.deepEqual(
    defaultModelFrom({ prefDefaultProvider: 'ollama', prefDefaultModel: 'gemma4:12b', defaultEffort: 'High' }),
    { provider: 'ollama', model: 'gemma4:12b', effort: 'high' },
  );
  assert.equal(defaultModelFrom({ prefDefaultProvider: 'ollama' }).provider, 'claude', 'half a choice is none');
});

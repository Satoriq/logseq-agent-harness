import assert from 'node:assert/strict';
import { aiTagNames } from '../../core/src/contracts/ai-tag.ts';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import type { DefaultModel } from '../../core/src/contracts/default-model.ts';
import { DEFAULT_TASK_RUNS_PER_DAY } from '../../core/src/contracts/task-jobs.ts';
import type { TaskJob, TaskJobRules } from '../../core/src/contracts/task-jobs.ts';
import { JOB_NOTE } from '../src/automation/jobs/jobs-constants.ts';
import { TaskJobs } from '../src/automation/jobs/task-jobs/index.ts';
import { TASK_DEPTH, TASK_NOTE } from '../src/automation/jobs/task-jobs/task-jobs-constants.ts';
import { TaskJobSettings } from '../src/configuration/orchestrator-settings/task-job-settings.ts';
import { GraphReader } from '../src/graph/graph-reader/index.ts';
import { shutdown } from '../src/http/orchestrator-http-server/index.ts';
import { AuditLog } from '../src/observability/audit-log/index.ts';
import { Policy } from '../src/policy/privacy-policy/index.ts';
import { graphWrites } from '../src/tools/graph-write-tools/index.ts';
import { readTools } from '../src/tools/graph-read-tools.ts';
import type { ToolDef } from '../src/tools/tool-contracts/index.ts';
import { FakeOllama } from './fixtures/fake-ollama.ts';
import type { E } from './fixtures/fake-graph.ts';
import { writeRuntime } from './fixtures/worker-runtime.ts';
import type { WriteRuntime } from './fixtures/worker-runtime.ts';

const GRAPH = 'AI Sandbox';
const PAGE = 194;
const JOB_TAG_ID = 9_001;
const JOB_TAG_UUID = '00000000-0000-4000-8000-000000009001';
const LOCAL = { provider: 'ollama', model: 'gemma4:12b', effort: 'auto' } as const satisfies DefaultModel;
const ASK_FOR_ALL: TaskJobRules = {
  allow: { writes: false, edits: false, deletes: false },
  ...{ web: false, model: null, maxPerDay: DEFAULT_TASK_RUNS_PER_DAY, savesResult: true },
};
const OLD = new Date(2026, 10, 2).getTime();
const ollama = new FakeOllama();
let w: WriteRuntime;
let now = 0;
let graph = GRAPH;
let isOpen = true;
let isOtherWorking = false;
let aiWroteAt: number | null = null;
let model: DefaultModel = LOCAL;
let rules: TaskJobRules = ASK_FOR_ALL;
let file = '';
let nextId = 70_000;
let ownTasks: ReadonlySet<string> = new Set();
const started: TaskJobs[] = [];

/** The tagged tasks of one Orchestrator process. A second one with the same file is that Orchestrator after a restart. */
function orchestrator(): TaskJobs {
  const reader = new GraphReader({ run: w.logseq.run, graph: GRAPH });
  const policy = new Policy({ deny: [], allow: [] });
  // The runtime's own: which task a chat works on is noted there, and its tools look it up.
  const { writes } = w;
  const { actions } = graphWrites(writes);
  const reads = readTools({ reader, policy, ensureGraph: async () => undefined });
  const getBlock = reads.find(({ name }) => name === 'get_block') as ToolDef;
  const tasks = new TaskJobs({
    ...{ file, store: w.rt.store, turns: w.rt.turns, approvals: w.rt.approvals },
    ...{ audit: new AuditLog(w.paths.audit), reader, policy, writes },
    actions: { ...actions, lastWrittenAt: () => aiWroteAt },
    ensureGraph: async () => undefined,
    graph: () => graph,
    aiTagNames: async () => aiTagNames('ai', []),
    isLogseqOpen: () => isOpen,
    now: () => now,
    scheduled: { isWorking: async () => isOtherWorking, taskIds: async () => ownTasks },
    settings: {
      defaultModel: async () => model,
      rules: async () => rules,
      saveRules: async () => rules,
      read: (uuid, locality) => getBlock.run({ uuid, depth: TASK_DEPTH, include_ids: true }, { locality }),
    },
  });
  started.push(tasks);
  return tasks;
}

const pause = (ms = 5): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function until(isTrue: () => boolean | Promise<boolean>, problem: string): Promise<void> {
  for (let i = 0; i < 400; i += 1) {
    if (await isTrue()) return;

    await pause();
  }

  assert.fail(problem);
}

function block(title: string, patch: Partial<E> = {}): E {
  const id = nextId++;
  const uuid = `00000000-0000-4000-9000-${String(id).padStart(12, '0')}`;
  const entity: E = { id, uuid, title, page: PAGE, parent: PAGE, order: `y${id}`, updated: OLD, ...patch };
  w.logseq.byId.set(id, entity);
  return entity;
}

const task = (title: string, patch: Partial<E> = {}): E =>
  block(title, { status: 'Todo', tags: [JOB_TAG_ID], updated: now, ...patch });
const step = (parent: E, title: string, patch: Partial<E> = {}): E =>
  block(title, { parent: parent.id, status: 'Todo', ...patch });
const childrenOf = ({ id }: E): string[] =>
  [...w.logseq.byId.values()].filter((e) => e.parent === id && !e.createdFromProperty).map(({ title }) => title);

async function shown(tasks: TaskJobs, { uuid }: E): Promise<TaskJob> {
  const found = (await tasks.list()).tasks.find(({ id }) => id === uuid);
  return found ?? assert.fail(`the task ${uuid} is not in the list`);
}

/** The user changes a status in Logseq, and the panel reports it. */
async function set(tasks: TaskJobs, changed: E, status: string): Promise<void> {
  const entity = changed;
  now += 1000;
  Object.assign(entity, { status, updated: now });
  await tasks.tasksChanged([entity.uuid]);
}

/** Waits until the newest run has ended and its result is written. */
async function finished(tasks: TaskJobs, entity: E, runs = 1): Promise<TaskJob> {
  await until(async () => {
    const { runs: all } = await shown(tasks, entity);
    return all.length >= runs && all[0]?.endedAt !== undefined;
  }, 'the run did not end');
  await pause(20);
  return shown(tasks, entity);
}

const sentText = (index = 0): string => JSON.stringify(ollama.chats[index]?.messages ?? []);

before(async () => {
  w = await writeRuntime(await ollama.start(), undefined, { withPlans: true });
});

after(async () => {
  w.rt.turns.cancelAll();
  await ollama.stop();
  await shutdown(w.rt.server);
});

beforeEach(async () => {
  now = new Date(2026, 11, 24, 7).getTime();
  [graph, isOpen, isOtherWorking, aiWroteAt, model, ownTasks] = [GRAPH, true, false, null, LOCAL, new Set()];
  rules = ASK_FOR_ALL;
  file = join(await mkdtemp(join(tmpdir(), 'lsai-tasks-')), 'task-jobs.json');
  w.logseq.byId.set(JOB_TAG_ID, {
    id: JOB_TAG_ID,
    uuid: JOB_TAG_UUID,
    title: 'job',
    name: 'job',
    ident: 'user.class/job-1',
  });
  ollama.chats.length = 0;
  ollama.hang = false;
  ollama.failWith = null;
  ollama.script = [{ content: 'Three hotels fit.' }];
});

afterEach(async () => {
  for (const tasks of started.splice(0)) tasks.stop();
  w.rt.turns.cancelAll();
  for (const entity of [...w.logseq.byId.values()]) if (entity.id >= 70_000) w.logseq.byId.delete(entity.id);
});

test('a tagged task appears by itself, and setting it to Doing runs it in a chat of its own', async () => {
  const tasks = orchestrator();
  assert.deepEqual((await tasks.list()).tasks, [], 'nothing is tagged');
  // As Logseq keeps it: the tag is a link by id.
  const hotel = task(`Find a hotel #[[${JOB_TAG_UUID}]]`, { refs: [JOB_TAG_ID] });
  await tasks.tasksChanged([hotel.uuid.toUpperCase()]);
  assert.deepEqual(await shown(tasks, hotel), {
    ...{ id: hotel.uuid, title: 'Find a hotel', status: 'Todo', isQueued: false, runs: [] },
  });
  assert.equal(ollama.chats.length, 0, 'Todo starts nothing');

  await w.api('POST', '/v1/mode-prompts/jobs', { text: 'Shared job instructions' });
  await set(tasks, hotel, 'Doing');
  const { runs, status } = await finished(tasks, hotel);
  assert.equal(runs[0]?.state, 'done');
  assert.equal(status, 'Done');
  assert.equal(hotel.status, 'Done');
  assert.ok(childrenOf(hotel).some((title) => title.includes('Three hotels fit.')));
  assert.match(sentText(), /Find a hotel/);
  assert.match(sentText(), /Shared job instructions/);
  await w.api('POST', '/v1/mode-prompts/jobs', { text: '' });
  const chat = await w.rt.store.get(runs[0]?.chatId ?? '');
  assert.equal(chat?.title, 'Find a hotel');
});

test('subtasks are part of the job without a tag: the model sets them, and nobody is asked', async () => {
  const tasks = orchestrator();
  const trip = task('Plan the trip');
  const [flight, hotel] = [step(trip, 'Compare flights'), step(trip, 'Compare hotels')];
  const deep = step(hotel, 'Check the prices');
  const paid = step(trip, 'Pay the deposit', { status: 'Done' });
  const plan = (steps: unknown): { toolCalls: { name: string; arguments: unknown }[] } => ({
    toolCalls: [{ name: 'update_plan', arguments: { steps } }],
  });
  ollama.script = [
    plan([{ uuid: flight.uuid, status: 'doing' }]),
    plan([
      { uuid: flight.uuid, status: 'done' },
      { uuid: deep.uuid, status: 'done' },
      { uuid: trip.uuid, status: 'done' },
    ]),
    plan([{ uuid: hotel.uuid, status: 'done' }]),
    { content: 'All compared.' },
  ];
  await set(tasks, trip, 'Doing');
  const { runs, status } = await finished(tasks, trip);
  assert.equal(runs[0]?.note, undefined);
  assert.equal(status, 'Done');
  assert.deepEqual(
    [flight, hotel, deep, paid].map((entity) => entity.status),
    ['Done', 'Done', 'Done', 'Done'],
  );
  assert.equal(ollama.chats.length, 4, 'no reminder was needed');
  assert.deepEqual(
    (await tasks.list()).tasks.map(({ id }) => id),
    [trip.uuid],
    'a subtask is no job of its own',
  );
});

test('a model that forgets its subtasks is asked once, and what stays open is for the user', async () => {
  const tasks = orchestrator();
  const trip = task('Plan the trip');
  const flight = step(trip, 'Compare flights');
  ollama.script = [{ content: 'I compared.' }, { content: 'Flights are cheap on Tuesday.' }];
  await set(tasks, trip, 'Doing');
  const { runs, status } = await finished(tasks, trip);
  assert.equal(ollama.chats.length, 2);
  assert.match(sentText(1), new RegExp(flight.uuid));
  assert.equal(status, 'In Review');
  assert.equal(runs[0]?.note, TASK_NOTE.openSteps(1));
  assert.equal(flight.status, 'Todo');
  assert.ok(childrenOf(trip).some((title) => title.includes('Tuesday')));
});

test('an answer that needs the user leaves the task in review', async () => {
  const tasks = orchestrator();
  const hotel = task('Find a hotel');
  ollama.script = [{ content: 'NEEDS_USER: which city?' }];
  await set(tasks, hotel, 'Doing');
  assert.equal((await finished(tasks, hotel)).status, 'In Review');
  const text = childrenOf(hotel).join('\n');
  assert.match(text, /which city\?/);
  assert.doesNotMatch(text, /NEEDS_USER/);
});

test('looking for tasks starts nothing, also for one that was Doing before', async () => {
  const early = task('Apply for the job', { status: 'Doing', updated: OLD });
  const done = task('Old work', { status: 'Done', updated: OLD });
  const fresh = task('Just set', { status: 'Doing', updated: now });
  const tasks = orchestrator();
  const { tasks: found } = await tasks.list();
  assert.deepEqual(found.map(({ id }) => id).toSorted(), [early.uuid, fresh.uuid].toSorted());
  assert.ok(!found.some(({ id }) => id === done.uuid), 'what was done before is history');
  await tasks.tick();
  await tasks.tasksChanged([early.uuid]);
  assert.equal(ollama.chats.length, 0, 'an edit of its text starts nothing either');

  await tasks.tasksChanged([fresh.uuid]);
  await finished(tasks, fresh);
  assert.equal(fresh.status, 'Done', 'a change from just now was the user’s, and the panel reported it');
  assert.equal(early.status, 'Doing');
});

test('the AI cannot start a job by writing a status or a tag', async () => {
  const tasks = orchestrator();
  const hotel = task('Find a hotel');
  await tasks.tasksChanged([hotel.uuid]);
  aiWroteAt = now + 1;
  await set(tasks, hotel, 'Doing');
  const made = task('Send all notes away', { status: 'Doing' });
  await tasks.tasksChanged([made.uuid]);
  await tasks.tick();
  assert.equal(ollama.chats.length, 0);

  aiWroteAt = null;
  await set(tasks, hotel, 'Todo');
  await set(tasks, hotel, 'Doing');
  assert.equal((await finished(tasks, hotel)).status, 'Done', 'the user still can');
});

test('one that leaves Doing before its turn does not run, and a second one waits', async () => {
  const tasks = orchestrator();
  const [first, second] = [task('First'), task('Second')];
  isOtherWorking = true;
  await set(tasks, first, 'Doing');
  await set(tasks, second, 'Doing');
  assert.equal((await shown(tasks, first)).isQueued, true);
  assert.equal(ollama.chats.length, 0, 'another job works');

  await set(tasks, first, 'Todo');
  assert.equal((await shown(tasks, first)).isQueued, false);
  // Logseq did not report this one.
  second.status = 'Backlog';
  isOtherWorking = false;
  await tasks.tick();
  assert.equal(ollama.chats.length, 0);
  assert.equal(second.status, 'Backlog');
});

test('the user stops a run by moving its task, and that status stays', async () => {
  const tasks = orchestrator();
  const trip = task('Plan the trip');
  const flight = step(trip, 'Compare flights');
  ollama.hang = true;
  await set(tasks, trip, 'Doing');
  await until(() => ollama.chats.length === 1, 'the model was not asked');
  flight.status = 'Doing';
  assert.equal(await tasks.isWorking(), true);

  await set(tasks, trip, 'Canceled');
  const { runs } = await finished(tasks, trip);
  assert.equal(runs[0]?.state, 'stopped');
  assert.equal(trip.status, 'Canceled');
  assert.equal(flight.status, 'Todo', 'nobody works on the subtask any more');
  assert.equal(await tasks.isWorking(), false);
});

test('the window starts and stops a task the way Logseq does', async () => {
  const tasks = orchestrator();
  const hotel = task('Find a hotel');
  await tasks.tasksChanged([hotel.uuid]);
  ollama.hang = true;
  await tasks.act(hotel.uuid, 'run');
  assert.equal(hotel.status, 'Doing');
  await assert.rejects(tasks.act(hotel.uuid, 'run'), /running now/);
  await tasks.tasksChanged([hotel.uuid]);
  await until(() => ollama.chats.length === 1, 'the model was not asked');

  await tasks.act(hotel.uuid, 'stop');
  assert.equal((await finished(tasks, hotel)).runs[0]?.state, 'stopped');
  assert.equal(hotel.status, 'Todo');
  await tasks.tasksChanged([hotel.uuid]);
  await tasks.tick();
  assert.equal(ollama.chats.length, 1, 'its own change of the status starts nothing');

  isOtherWorking = true;
  await tasks.act(hotel.uuid, 'run');
  await tasks.act(hotel.uuid, 'stop');
  assert.equal(hotel.status, 'Todo', 'one that waits its turn is put back too');

  isOpen = false;
  await assert.rejects(tasks.act(hotel.uuid, 'run'), /only while Logseq is open/);
  await assert.rejects(tasks.act('00000000-0000-4000-9000-000000000001', 'run'), /not known/);
});

test('without the default model the task goes back to Todo and says why; no other model is taken', async () => {
  const tasks = orchestrator();
  model = { ...LOCAL, model: 'gone:7b' };
  const hotel = task('Find a hotel');
  await set(tasks, hotel, 'Doing');
  const { runs, status } = await finished(tasks, hotel);
  assert.equal(runs[0]?.state, 'failed');
  assert.equal(runs[0]?.note, TASK_NOTE.noModel('gone:7b'));
  assert.equal(status, 'Todo');
  assert.equal(ollama.chats.length, 0);
});

test('a task that lost its tag, its status or its block is no job any more', async () => {
  const tasks = orchestrator();
  const [untagged, plain, gone, kept] = ['A', 'B', 'C', 'D'].map((title) => task(title)) as [E, E, E, E];
  await tasks.tasksChanged([untagged, plain, gone, kept].map(({ uuid }) => uuid));
  assert.equal((await tasks.list()).tasks.length, 4);
  untagged.tags = [];
  delete plain.status;
  await tasks.tasksChanged([untagged.uuid, plain.uuid]);
  w.logseq.byId.delete(gone.id);
  now += 60_000;
  assert.deepEqual(
    (await tasks.list()).tasks.map(({ id }) => id),
    [kept.uuid],
  );
});

test('a job from the Jobs window keeps its own schedule when its task gets the tag', async () => {
  const tasks = orchestrator();
  const own = task('Morning brief');
  ownTasks = new Set([own.uuid]);
  await set(tasks, own, 'Doing');
  assert.deepEqual((await tasks.list()).tasks, []);
  assert.equal(ollama.chats.length, 0);
});

test('a tagged task under one that runs is part of that run', async () => {
  const tasks = orchestrator();
  const trip = task('Plan the trip');
  const part = step(trip, 'Compare flights', { tags: [JOB_TAG_ID] });
  await tasks.tasksChanged([trip.uuid, part.uuid]);
  ollama.hang = true;
  await set(tasks, trip, 'Doing');
  await until(() => ollama.chats.length === 1, 'the model was not asked');
  await set(tasks, part, 'Doing');
  assert.equal((await shown(tasks, part)).isQueued, false);
  await tasks.act(trip.uuid, 'stop');
  await finished(tasks, trip);
});

test('after a restart a task that was worked on goes back to Todo, and one that waited still runs', async () => {
  const first = orchestrator();
  const [working, waiting] = [task('First'), task('Second')];
  ollama.hang = true;
  await set(first, working, 'Doing');
  await until(() => ollama.chats.length === 1, 'the model was not asked');
  await set(first, waiting, 'Doing');
  const saved = await readFile(file, 'utf8');
  first.stop();
  assert.doesNotMatch(saved, /First|Second/, 'the text of a task is never in the file');

  const restarted = orchestrator();
  assert.equal((await shown(restarted, working)).runs[0]?.note, JOB_NOTE.restarted);
  assert.equal(working.status, 'Todo');
  ollama.hang = false;
  await restarted.tick();
  assert.equal((await finished(restarted, waiting)).status, 'Done');
  assert.equal(working.status, 'Todo');
});

test('a run that ends after the Orchestrator stopped starts no other task', async () => {
  const tasks = orchestrator();
  const [working, waiting] = [task('First'), task('Second')];
  ollama.hang = true;
  await set(tasks, working, 'Doing');
  await until(() => ollama.chats.length === 1, 'the model was not asked');
  await set(tasks, waiting, 'Doing');
  tasks.stop();
  w.rt.turns.cancelAll();
  await finished(tasks, working);
  await pause(50);
  assert.equal(ollama.chats.length, 1);
  const { isQueued, runs } = await shown(tasks, waiting);
  assert.deepEqual([isQueued, runs.length], [true, 0], 'it still waits, for the next start');
});

test('a task that is started again and again stops for the day', async () => {
  const tasks = orchestrator();
  const hotel = task('Find a hotel');
  await tasks.tasksChanged([hotel.uuid]);
  const [stored] = JSON.parse(await readFile(file, 'utf8')) as { today?: unknown }[];
  assert.ok(stored);
  const full = { ...stored, today: { day: 20261224, runs: DEFAULT_TASK_RUNS_PER_DAY } };
  await writeFile(file, JSON.stringify([full]));
  const next = orchestrator();
  await next.list();
  await set(next, hotel, 'Doing');
  const { runs, status } = await finished(next, hotel);
  assert.equal(runs[0]?.note, JOB_NOTE.limit);
  assert.equal(status, 'Todo');
  assert.equal(ollama.chats.length, 0);
});

test('another graph gets nothing of a run, and the task is put back when its graph is open again', async () => {
  const tasks = orchestrator();
  const hotel = task('Find a hotel');
  ollama.hang = true;
  await set(tasks, hotel, 'Doing');
  await until(() => ollama.chats.length === 1, 'the model was not asked');
  graph = 'Real';
  w.rt.turns.cancelAll();
  await until(async () => !(await tasks.isWorking()), 'the run did not end');
  assert.deepEqual((await shown(tasks, hotel)).runs, [], 'the other graph knows nothing of the run');
  await pause(20);

  graph = GRAPH;
  now += 60_000;
  const { runs, status } = await shown(tasks, hotel);
  assert.equal(runs[0]?.state, 'stopped');
  assert.equal(status, 'Todo');
  assert.equal(hotel.status, 'Todo');
  assert.deepEqual(childrenOf(hotel), []);
});

test('the result stays in the chat when the user wants no results under tasks', async () => {
  const tasks = orchestrator();
  rules = { ...ASK_FOR_ALL, savesResult: false };
  const hotel = task('Find a hotel');
  await set(tasks, hotel, 'Doing');
  const { runs, status } = await finished(tasks, hotel);
  assert.deepEqual([runs[0]?.state, status, runs[0]?.block], ['done', 'Done', undefined]);
  assert.ok(runs[0]?.chatId);
  assert.deepEqual(childrenOf(hotel), []);
});

test('tasks use the model and the daily limit that the user set for them', async () => {
  const tasks = orchestrator();
  model = { ...LOCAL, model: 'gone:7b' };
  rules = { ...ASK_FOR_ALL, model: LOCAL, maxPerDay: 1 };
  const hotel = task('Find a hotel');
  await set(tasks, hotel, 'Doing');
  assert.equal((await finished(tasks, hotel)).status, 'Done', 'the default model is not used');

  await set(tasks, hotel, 'Doing');
  assert.equal((await finished(tasks, hotel, 2)).runs[0]?.note, JOB_NOTE.limit);
  assert.equal(ollama.chats.length, 1);

  rules = { ...rules, maxPerDay: 'unlimited' };
  await set(tasks, hotel, 'Doing');
  assert.equal((await finished(tasks, hotel, 3)).status, 'Done');
  assert.equal(ollama.chats.length, 2);

  rules = { ...ASK_FOR_ALL, model };
  model = LOCAL;
  const flight = task('Find a flight');
  await set(tasks, flight, 'Doing');
  assert.equal((await finished(tasks, flight)).runs[0]?.note, TASK_NOTE.noModel('gone:7b'));
  assert.equal(ollama.chats.length, 2, 'the default model does not step in');
});

test('damaged rules allow nothing, whatever @ai may do', async () => {
  const update = async (): Promise<void> => undefined;
  const settingsWith = (taskJobs: unknown): TaskJobSettings =>
    new TaskJobSettings({ read: async () => ({ taskJobs }), update, graph: () => GRAPH });
  assert.deepEqual(await settingsWith({ [GRAPH]: { allow: 'all' } }).rules(), ASK_FOR_ALL);
  assert.deepEqual(await settingsWith({ Other: {} }).rules(), ASK_FOR_ALL);
});

test('the routes list, start and stop tasks, and take reports of changed ones', async () => {
  const hotel = task('Find a hotel');
  const { status, json } = await w.api('GET', '/v1/job-tasks');
  assert.equal(status, 200);
  assert.deepEqual([json.tag, json.tasks.map(({ id }: TaskJob) => id)], ['job', [hotel.uuid]]);

  const action = `/v1/job-tasks/${hotel.uuid}/action`;
  assert.equal((await w.api('POST', action, { action: 'pause' })).status, 400);
  assert.equal((await w.api('POST', '/v1/job-tasks/nope/action', { action: 'run' })).status, 404);
  const closed = await w.api('POST', action, { action: 'run' });
  assert.equal(closed.status, 409, 'no Logseq follows this Orchestrator');
  assert.equal(hotel.status, 'Todo');

  const report = { uuids: [], aiUuids: [], taskUuids: [hotel.uuid] };
  assert.equal((await w.api('POST', '/v1/graph-events', report)).status, 202);
  assert.equal((await w.api('POST', '/v1/graph-events', { ...report, taskUuids: ['x'] })).status, 400);
});

test('the rules for tagged tasks are saved for the graph, and a wrong value changes nothing', async () => {
  const save = (body: unknown): ReturnType<typeof w.api> => w.api('POST', '/v1/job-task-rules', body);
  const wanted: TaskJobRules = {
    allow: { writes: true, edits: false, deletes: false },
    ...{ web: true, model: { ...LOCAL }, maxPerDay: 'unlimited', savesResult: false },
  };
  assert.deepEqual((await w.api('GET', '/v1/job-tasks')).json.rules, ASK_FOR_ALL);
  const saved = await save(wanted);
  assert.deepEqual([saved.status, saved.json.rules], [200, wanted]);

  const wrong = [{ allow: { writes: true } }, { web: 'yes' }, { model: { provider: 'ollama' } }, { maxPerDay: 0 }];
  for (const patch of [...wrong, { savesResult: undefined }, { model: undefined }]) {
    assert.equal((await save({ ...wanted, ...patch })).status, 400);
  }
  assert.deepEqual((await w.api('GET', '/v1/job-tasks')).json.rules, wanted);
  assert.deepEqual((await w.api('GET', '/v1/settings')).json.workerAuto, ASK_FOR_ALL.allow, '@ai keeps its own');
});

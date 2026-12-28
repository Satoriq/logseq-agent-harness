import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { InvestigationRequest } from '../../core/src/contracts/investigations.ts';
import { ContentReview } from '../src/approvals/content-review/index.ts';
import { parseReply } from '../src/investigations/investigation-answer.ts';
import { findingsOf } from '../src/investigations/investigation-records.ts';
import { InvestigationRunner, RUNNER_ERROR } from '../src/investigations/investigation-runner.ts';
import { InvestigationStore } from '../src/investigations/investigation-store.ts';
import type { ConsultRequest, Provider } from '../src/providers/provider-types.ts';
import { openProjectTool } from '../../core/src/projects/open-project.ts';
import { NoteSources } from '../src/rag/note-sources.ts';
import { readTools } from '../src/tools/graph-read-tools.ts';
import { graphWrites } from '../src/tools/graph-write-tools/index.ts';
import type { ToolContext } from '../src/tools/tool-contracts/index.ts';
import { WORK_DEFAULTS } from '../../core/src/contracts/work-limits.ts';
import { GARDEN, fullGraph, PRIVATE_TAG, SOIL, uuid } from './fixtures/project-graph.ts';

const SECRET = 'lime from the neighbour';
const ASK: InvestigationRequest = {
  ...{ question: 'Is the [[soil]] acid?', scope: 'project', words: '' },
  choice: { provider: 'cloud', model: 'm' },
};

type Reply = (request: ConsultRequest) => string | Promise<string>;

/** Quotes one line of the first notes it gets, and answers every later step in the simplest way. */
function reader(line: string): Reply {
  return ({ question, systemPrompt = '' }) => {
    if (systemPrompt.includes('You finish')) return '{"answer": ["Yes, it is."], "next_steps": ["Measure it"]}';
    if (systemPrompt.includes('You check')) return '{"findings": []}';

    const number = new RegExp(`^\\[(\\d+)\\] (?:· )*${line}`, 'mu').exec(question)?.[1];
    if (!number) return 'Nothing here.\n```json\n{"findings": [], "hypotheses": []}\n```';

    const quote = { line: Number(number), quote: line, text: 'The soil is acid', hypothesis: 1, supports: true };
    const invented = { ...quote, quote: 'peat everywhere', text: 'made up' };
    return JSON.stringify({ findings: [quote, invented], hypotheses: ['Compost makes it acid'] });
  };
}

async function garden(replies: Partial<Record<'cloud' | 'local', Reply>> = {}, words: string[] = []) {
  const graph = fullGraph((id) => store.writtenFrom(id));
  const folder = await mkdtemp(join(tmpdir(), 'lsai-investigations-'));
  const runDir = await mkdtemp(join(folder, 'run-'));
  const files = await mkdtemp(join(folder, 'files-'));
  const store = new InvestigationStore(files);
  const requests: (ConsultRequest & { provider: string })[] = [];
  const provider = (id: 'cloud' | 'local'): Provider => ({
    ...{ id, label: id, locality: id },
    models: async () => [{ id: 'm', label: `${id} model`, efforts: [], contextWindowTokens: 400 }],
    runTurn: async () => ({ stopReason: 'end' }),
    complete: async (request) => {
      requests.push({ ...request, provider: id });
      return (replies[id] ?? reader('compost is acid'))(request);
    },
  });
  const writes = {
    ...graph.dependencies,
    ...{ run: graph.logseq.run, graph: 'AI Sandbox', writeGraphs: ['AI Sandbox'], runDir, investigations: store },
    aiTagEnabled: async () => false,
  };
  const { tools: writeTools, actions } = graphWrites(writes);
  const tools = [openProjectTool(graph.dependencies), ...readTools(graph.dependencies), ...writeTools];
  const { investigations } = actions;
  assert.ok(investigations);
  const providers = [provider('cloud'), provider('local')];
  const review = new ContentReview({ words: async () => words });
  const runner = new InvestigationRunner({
    prompt: () => Promise.resolve('Check soil acidity.'),
    ...{ investigations, writes, providers: () => providers, limits: async () => WORK_DEFAULTS, review },
  });
  const settled = async (): Promise<void> => {
    while (runner.isBusy) await new Promise((resolve) => setTimeout(resolve, 5));
  };
  const blocks = () => [...graph.logseq.byId.values()];
  const find = (title: string) => blocks().find((block) => block.title === title);
  const under = (title: string): string[] => {
    const parent = find(title)?.id;
    return blocks()
      .filter((block) => block.parent === parent)
      .map((block) => block.title);
  };
  const cards: string[] = [];
  const context: ToolContext = {
    ...{ locality: 'cloud', client: 'claude-code', homeProject: uuid(GARDEN), chatId: 'apps' },
    approve: async (card) => {
      cards.push(`${card.title}: ${card.target}${card.auto ? ' (auto)' : ''}`);
      return {
        view: { ...card, id: 'a', chatId: 'apps', turnId: 't', createdAt: 0 },
        decision: { decision: 'apply', reason: 'user' },
      };
    },
  };
  const call = async (name: string, args: Record<string, unknown>, more: Partial<ToolContext> = {}) => {
    const tool = tools.find((candidate) => candidate.name === name);
    assert.ok(tool, name);
    return (await tool.run(args, { ...context, ...more })).text;
  };
  return { ...graph, writes, store, files, runner, requests, settled, find, under, cards, call, blocks, runDir };
}

const project = uuid(GARDEN);
const readRequests = (requests: ConsultRequest[]) =>
  requests.filter(({ systemPrompt }) => systemPrompt?.includes('You investigate'));

test('an investigation reads every note once, keeps proven findings only, and writes the answer', async () => {
  const { runner, requests, settled, find, under, files, runDir } = await garden();
  const estimate = await runner.estimate(project, ASK);
  assert.ok(estimate.notes >= 5 && estimate.tokens > 0);
  const id = await runner.start(project, ASK);
  await settled();

  assert.ok(
    requests.length > 0 && requests.every(({ systemPrompt }) => systemPrompt?.startsWith('Check soil acidity.')),
  );
  const [summary] = await runner.list(project);
  assert.equal(summary?.uuid, id);
  assert.equal(summary?.problem, undefined);
  assert.deepEqual([summary?.state, summary?.read, summary?.total], ['done', estimate.notes, estimate.notes]);
  assert.ok(find('Is the soil acid?'), 'the question is plain words');
  assert.equal(under('Investigations').length, 1);
  assert.deepEqual(under('Findings'), ['The soil is acid']);
  assert.deepEqual(under('Hypotheses'), ['Compost makes it acid']);
  assert.deepEqual(under('The soil is acid'), [
    `“compost is acid” [[${uuid(SOIL + 10)}]]`,
    `Speaks for: [[${find('Compost makes it acid')?.uuid}]]`,
  ]);
  assert.ok(find('Yes, it is.') && find('Measure it') && find('Status: finished'));

  const lines = readRequests(requests).flatMap(({ question }) => question.match(/^\[\d+\] .+$/gmu) ?? []);
  const texts = lines.map((line) => line.replace(/^\[\d+\] /u, ''));
  assert.equal(new Set(texts).size, texts.length, 'no line was read twice');
  assert.ok(!texts.some((text) => text.includes('Answer in two sentences')), 'instructions are no evidence');
  assert.ok(!texts.includes('compost at work'), 'a page outside the project');

  const [file] = await readdir(files);
  const stored = await readFile(join(files, file as string), 'utf8');
  assert.doesNotMatch(stored, /acid|compost/iu, 'the file holds no note text');
  assert.deepEqual(await readdir(runDir), []);
});

test('it stops at a limit and another model goes on without reading a note twice', async () => {
  const { runner, requests, settled, put, logseq } = await garden();
  const id = await runner.start(project, { ...ASK, maxNotes: 2 });
  await settled();
  const [stopped] = await runner.list(project);
  assert.equal(stopped?.state, 'stopped');
  assert.ok((stopped?.read ?? 0) >= 2 && (stopped?.read ?? 0) < (stopped?.total ?? 0));
  const before = new Set(requests.flatMap(({ question }) => question.match(/^\[\d+\] .+$/gmu) ?? []));

  put(9100, 'A new page note', { page: SOIL, parent: SOIL, order: 'z5' });
  assert.ok(logseq.byId.has(9100));
  await runner.resume(id, { provider: 'local', model: 'm' });
  await settled();
  const after = readRequests(requests.filter(({ provider }) => provider === 'local'));
  const texts = after.flatMap(({ question }) => question.match(/^\[\d+\] .+$/gmu) ?? []);
  assert.ok(texts.every((text) => ![...before].some((old) => old.slice(4) === text.slice(4))));
  assert.equal((await runner.list(project))[0]?.state, 'done');
});

test('what a local model found stays away from a cloud model that goes on', async () => {
  const graph = await garden({ local: reader(SECRET) });
  const { runner, requests, settled, put, store, find } = graph;
  put(9200, SECRET, { page: SOIL, parent: SOIL, order: 'a9', tags: [PRIVATE_TAG] });
  const id = await runner.start(project, { ...ASK, choice: { provider: 'local', model: 'm' }, maxNotes: 100 });
  await settled();
  assert.ok(find('The soil is acid'), 'the local model could read it');

  put(9201, 'Something new', { page: SOIL, parent: SOIL, order: 'b0' });
  await runner.resume(id, { provider: 'cloud', model: 'm' });
  await settled();
  const sent = requests.filter(({ provider }) => provider === 'cloud').map(({ question }) => question);
  assert.ok(sent.length > 0);
  assert.ok(sent.every((text) => !text.includes(SECRET) && !text.includes('The soil is acid')));
  assert.ok(sent.every((text) => !text.includes('Compost makes it acid')));
  assert.equal((await store.get(id))?.findings.length, 1, 'it is only left out for the cloud model');
});

type Garden = Awaited<ReturnType<typeof garden>>;

/** All that a model can get of an investigation, by every way there is. */
async function everyRead({ blocks, call, dependencies, find }: Garden, locality: 'cloud' | 'local'): Promise<string> {
  const page = blocks().filter((block) => block.page === GARDEN && block.uuid);
  const calls: [string, Record<string, unknown>][] = [
    ['open_project', {}],
    ['open_project', { part: 'Investigations' }],
    ['get_page', { title: 'Garden', depth: 9 }],
    ['get_backlinks', { title: 'Soil test' }],
    ...['acid', 'measure'].map((query): [string, Record<string, unknown>] => ['search_blocks', { query }]),
    ...page.map((block): [string, Record<string, unknown>] => ['get_block', { uuid: block.uuid, depth: 9 }]),
  ];
  const texts = await Promise.all(calls.map(([name, args]) => call(name, args, { locality }).catch(String)));
  const refs = page.map((block) => ({ uuid: block.uuid as string, ordinal: 0 }));
  const { text } = await new NoteSources(dependencies).render(refs, { locality });
  assert.ok(find('Findings'));
  return [...texts, text].join('\n');
}

const COPIED = /The soil is acid|“compost is acid|Compost makes it acid|Yes, it is|Measure it/u;

test('a finding, and what rests on it, is hidden from cloud models while its source is private', async () => {
  const kit = await garden();
  await kit.runner.start(project, ASK);
  await kit.settled();
  const source = kit.logseq.byId.get(SOIL + 10);
  const soil = kit.logseq.byId.get(SOIL);
  assert.ok(source && soil);
  const before = kit.logseq.writes.length;
  for (const words of ['The soil is acid', '“compost is acid', 'Compost makes it acid', 'Yes, it is', 'Measure it']) {
    assert.ok((await everyRead(kit, 'cloud')).includes(words), words);
  }

  for (const marked of [source, soil]) {
    marked.tags = [PRIVATE_TAG];
    const seen = await everyRead(kit, 'cloud');
    assert.doesNotMatch(seen, COPIED);
    assert.match(seen, /Is the soil acid/u, 'the question is the user’s own');
    assert.match(await everyRead(kit, 'local'), /The soil is acid[^]*“compost is acid|“compost is acid/u);
    marked.tags = [];
    assert.match(await everyRead(kit, 'cloud'), /The soil is acid/u, 'back when the mark is gone');
  }

  assert.equal(kit.logseq.writes.length, before, 'nothing is written');
  kit.logseq.byId.delete(source.id);
  assert.doesNotMatch(await everyRead(kit, 'cloud'), COPIED, 'a deleted source');
  assert.match(await everyRead(kit, 'local'), /The soil is acid/u);
});

test('a source that no model may see hides its finding from local models too, also in a moved investigation', async () => {
  const kit = await garden();
  await kit.runner.start(project, ASK);
  await kit.settled();
  const question = kit.find('Is the soil acid?');
  assert.ok(question);
  question.parent = GARDEN;
  kit.dependencies.policy.setLevels({
    local: [],
    cloud: [],
    none: [{ kind: 'page', title: 'soil test', source: 's' }],
  });
  for (const locality of ['cloud', 'local'] as const) assert.doesNotMatch(await everyRead(kit, locality), COPIED);
});

test('a cloud model that goes on writes an answer without the private note, and that one stays readable', async () => {
  let answer = 'First answer';
  const line = reader('compost is acid');
  const other = reader('compost arrived');
  const kit = await garden({
    cloud: async (request) => {
      if (request.systemPrompt?.includes('You finish')) return JSON.stringify({ answer: [answer], next_steps: [] });

      const parts = [await line(request), (await other(request)).replaceAll('The soil is acid', 'It arrived')]
        .filter((part) => part.includes('"quote"'))
        .map((part) => JSON.parse(part) as { findings: { text: string; hypothesis: number | null }[] });
      const findings = parts.flatMap((part) => part.findings);
      for (const finding of findings) if (finding.text === 'It arrived') finding.hypothesis = null;

      return JSON.stringify({
        findings,
        hypotheses: findings.some(({ text }) => text === 'The soil is acid') ? ['Compost makes it acid'] : [],
      });
    },
  });
  const id = await kit.runner.start(project, ASK);
  await kit.settled();
  assert.ok(kit.find('The soil is acid') && kit.find('It arrived'));
  kit.logseq.byId.get(SOIL + 10)!.tags = [PRIVATE_TAG];
  answer = 'Second answer';
  const count = kit.requests.length;
  await kit.runner.resume(id, ASK.choice);
  await kit.settled();
  const sent = kit.requests.slice(count).map(({ question }) => question);
  assert.equal(sent.length, 1);
  assert.doesNotMatch(sent[0] ?? '', /The soil is acid|Compost makes it acid/u);
  const seen = await everyRead(kit, 'cloud');
  assert.match(seen, /Second answer/u);
  assert.match(seen, /It arrived/u);
  assert.doesNotMatch(seen, /First answer|The soil is acid|Compost makes it acid/u);

  await kit.runner.resume(id, ASK.choice);
  await kit.settled();
  assert.equal(kit.requests.length, count + 1, 'one new answer is enough');
});

test('a hypothesis without a finding is hidden once a note of its step is private', async () => {
  const kit = await garden({
    cloud: ({ systemPrompt }) =>
      systemPrompt?.includes('You finish')
        ? JSON.stringify({ answer: ['Unproven answer'], next_steps: [] })
        : JSON.stringify({ findings: [], hypotheses: ['Unproven guess'] }),
  });
  await kit.runner.start(project, ASK);
  await kit.settled();
  assert.match(await everyRead(kit, 'cloud'), /Unproven guess[^]*Unproven answer|Unproven answer[^]*Unproven guess/u);
  kit.logseq.byId.get(SOIL + 10)!.tags = [PRIVATE_TAG];
  assert.doesNotMatch(await everyRead(kit, 'cloud'), /Unproven/u);
  assert.match(await everyRead(kit, 'local'), /Unproven guess/u);
});

test('a finding stays hidden when its quote was changed by hand', async () => {
  const kit = await garden();
  await kit.runner.start(project, ASK);
  await kit.settled();
  const quote = kit.blocks().find(({ title }) => title?.startsWith('“compost is acid'));
  assert.ok(quote);
  quote.title = 'my own words';
  kit.logseq.byId.get(SOIL + 10)!.tags = [PRIVATE_TAG];
  assert.doesNotMatch(await everyRead(kit, 'cloud'), /The soil is acid/u);
});

test('a local model that goes on after a source was deleted does not answer again and again', async () => {
  const [first, second] = [reader('compost is acid'), reader('compost arrived')];
  const kit = await garden({
    local: async (request) => {
      const replies = [await first(request), await second(request)];
      const parts = replies.filter((reply) => reply.includes('"quote"')).map((reply) => JSON.parse(reply));
      if (parts.length === 0) return replies[0] ?? '';

      return JSON.stringify({ ...parts[0], findings: parts.flatMap(({ findings }) => findings) });
    },
  });
  const local = { ...ASK, choice: { ...ASK.choice, provider: 'local' } } as InvestigationRequest;
  const id = await kit.runner.start(project, local);
  await kit.settled();
  assert.equal((await kit.store.get(id))?.findings.length, 2);
  kit.logseq.byId.delete(SOIL + 10);
  await kit.runner.resume(id, local.choice);
  await kit.settled();
  const count = kit.requests.length;
  await kit.runner.resume(id, local.choice);
  await kit.settled();
  assert.equal(kit.requests.length, count, 'nothing is left to do');
});

test('a changed source ends its finding, and the note is read again', async () => {
  const { runner, requests, settled, find, under, store, logseq } = await garden();
  const id = await runner.start(project, ASK);
  await settled();
  const source = logseq.byId.get(SOIL + 10);
  assert.ok(source);
  source.title = 'compost is neutral';
  const count = requests.length;
  await runner.resume(id, ASK.choice);
  await settled();
  assert.match(under('The soil is acid').at(-1) ?? '', /source has changed/);
  assert.equal((await store.get(id))?.findings.length, 0);
  const again = readRequests(requests.slice(count));
  assert.equal(again.length, 1);
  assert.match(again[0]?.question ?? '', /compost is neutral/);
  assert.ok(find('Status: finished'));
});

test('lines with banned words are left out, and a model without the format stops with the reason', async () => {
  const banned = await garden({}, ['tomatoes']);
  await banned.runner.start(project, ASK);
  await banned.settled();
  assert.ok(banned.requests.every(({ question }) => !/tomatoes/iu.test(question)));
  assert.ok(banned.requests.some(({ question }) => question.includes('[removed]')));

  const wordy = await garden({ cloud: () => 'I think it is acid.' });
  await wordy.runner.start(project, ASK);
  await wordy.settled();
  const [summary] = await wordy.runner.list(project);
  assert.deepEqual([summary?.state, summary?.problem, summary?.read], ['stopped', RUNNER_ERROR.format, 0]);
  await assert.rejects(wordy.runner.start(project, { ...ASK, choice: { provider: 'x', model: 'm' } }), /not available/);
});

test('the whole graph without keywords includes unrelated pages and journals, respecting privacy', async () => {
  const { runner, requests, settled, page, put } = await garden();
  const request = { ...ASK, scope: 'graph' } as const;
  const before = await runner.estimate(project, request);
  for (let id = 10000; id < 10080; id += 2) {
    page(id, `Notebook ${id}`);
    put(id + 1, `Unrelated entry ${id}`, { page: id, parent: id, order: 'a0' });
  }
  page(10100, 'Hidden notebook', { tags: [PRIVATE_TAG] });
  put(10101, SECRET, { page: 10100, parent: 10100, order: 'a0' });
  put(10102, SECRET, { page: 10000, parent: 10001, order: 'a0', tags: [PRIVATE_TAG] });
  const estimate = await runner.estimate(project, request);
  assert.equal(estimate.notes, before.notes + 40);
  const filtered = await runner.estimate(project, { ...request, words: 'compost' });
  assert.ok(filtered.notes > 0 && filtered.notes < before.notes);
  assert.equal(requests.length, 0);

  await runner.start(project, request);
  await settled();
  const [summary] = await runner.list(project);
  assert.equal(summary?.problem, undefined);
  assert.deepEqual([summary?.state, summary?.read], ['done', estimate.notes]);
  const sent = readRequests(requests)
    .map(({ question }) => question)
    .join('\n');
  assert.equal(sent.match(/Unrelated entry \d+/gu)?.length, 40);
  assert.match(sent, /compost price/u);
  assert.match(sent, /Tomatoes by July/u);
  assert.ok(!sent.includes(SECRET));
  assert.doesNotMatch(sent, /Use metric units|Status: not finished/u);
});

test('changed privacy rules end the run before anything more is sent', async () => {
  const wordy = await garden({
    cloud: () => {
      wordy.dependencies.policy.setLevels({ local: [], cloud: [], none: [] });
      return 'not the format';
    },
  });
  await wordy.runner.start(project, ASK);
  await wordy.settled();
  const [summary] = await wordy.runner.list(project);
  assert.equal(summary?.problem, RUNNER_ERROR.changed);
  assert.equal(wordy.requests.length, 1);
});

test('Stop ends the running step, and its notes are read later', async () => {
  let waiting = 0;
  const forever: Reply = ({ signal }) =>
    new Promise((_resolve, reject) => {
      waiting += 1;
      signal?.addEventListener('abort', () => reject(new Error('aborted')));
    });
  const { runner, find } = await garden({ cloud: forever });
  await runner.start(project, ASK);
  while (waiting === 0) await new Promise((resolve) => setTimeout(resolve, 5));
  await assert.rejects(runner.start(project, ASK), /Another investigation is running/);
  await runner.stop();
  const [summary] = await runner.list(project);
  assert.deepEqual([summary?.state, summary?.read, summary?.problem], ['stopped', 0, undefined]);
  assert.ok(find('Status: not finished'));
});

test('an app starts one behind a card, and saves findings without one', async () => {
  const { call, cards, under, runner } = await garden();
  const started = await call('start_investigation', { question: 'Is the soil acid?', words: 'compost' });
  const investigation = /\[id:([0-9a-f-]+)\]/u.exec(started)?.[1] as string;
  assert.match(
    cards[0] ?? '',
    /^Start an investigation: graph "AI Sandbox", under "Investigations" on page "Garden", \d+ notes/u,
  );
  assert.doesNotMatch(cards[0] ?? '', /auto/u);

  const batch = await call('next_notes', { investigation });
  const id = /^Batch: (\S+)/u.exec(batch)?.[1];
  assert.match(batch, /Step: read/);
  assert.doesNotMatch(batch, /tomatoes/iu, 'only notes with the words');
  const line = Number(/^\[(\d+)\] compost is acid/mu.exec(batch)?.[1]);
  const finding = { line, quote: 'Compost  is acid', text: 'Acid #now [[Link]]' };
  const saved = await call('save_findings', {
    ...{ investigation, batch: id, hypotheses: ['It is acid'] },
    findings: [finding, { ...finding, quote: 'not there at all' }],
  });
  assert.match(saved, /^Saved 1 finding\. 1 left out/u);
  assert.equal(under('Findings').length, 1);
  assert.doesNotMatch(under('Findings')[0] ?? '', /\[\[|#now/u, 'model text links and tags nothing');
  assert.equal(cards.length, 1);
  await assert.rejects(call('save_findings', { investigation, batch: id }), /not open any more/);

  const check = await call('next_notes', { investigation });
  assert.match(check, /Step: check[\s\S]+Hypothesis to check: 1/u);
  await call('save_findings', { investigation, batch: /^Batch: (\S+)/u.exec(check)?.[1], findings: [] });
  const last = await call('next_notes', { investigation });
  const batchId = /^Batch: (\S+)/u.exec(last)?.[1];
  assert.match(last, /Step: answer/);
  await assert.rejects(call('save_findings', { investigation, batch: batchId }), /give the answer/);
  await call('save_findings', { investigation, batch: batchId, answer: ['Yes'] });
  assert.match(await call('next_notes', { investigation }), /finished/);
  assert.equal((await runner.list(project))[0]?.state, 'done');
});

test('a limited app reaches only the investigations of its project, and never the whole graph', async () => {
  const { call, runner, settled, dependencies, put } = await garden();
  const { ProjectScopes } = await import('../../core/src/projects/project-scopes.ts');
  const limited = { project: new ProjectScopes(dependencies).access({ uuid: project, locality: 'cloud' }, true) };
  const question = 'Compost?';
  await assert.rejects(call('start_investigation', { question, scope: 'graph' }, limited), /whole graph/);
  await assert.rejects(
    call('start_investigation', { question, scope: 'graph', words: 'compost' }, limited),
    /whole graph/,
  );
  const investigation = await runner.start(project, { ...ASK, scope: 'graph', words: 'compost', maxNotes: 1 });
  await settled();
  await assert.rejects(call('next_notes', { investigation }, limited), /covers the whole graph/);
  assert.match(await call('next_notes', { investigation }), /Batch/);

  put(9300, 'Private one', { page: SOIL, parent: SOIL, order: 'a5', tags: [PRIVATE_TAG] });
  await assert.rejects(call('next_notes', { investigation: uuid(9300) }), /No block with id/);
  await assert.rejects(call('next_notes', { investigation: uuid(SOIL + 10) }), /no investigation/);
});

test('forgetting a note removes what was found in it, and removing the project removes the records', async () => {
  const { runner, settled, writes, store, under } = await garden();
  const id = await runner.start(project, ASK);
  await settled();
  const findings = findingsOf(writes, store);
  assert.equal(await findings.count([uuid(SOIL + 10)]), 1);
  await findings.drop([uuid(SOIL + 10)]);
  assert.deepEqual(under('Findings'), []);
  assert.equal((await store.get(id))?.findings.length, 0);
  await runner.forgetProject(project);
  assert.equal(await store.get(id), null);
});

test('an answer is read also with words around it, and wrong parts are dropped', () => {
  const answer = parseReply(
    'Sure!\n{"findings": [{"line": "3", "quote": " a  b ", "text": "t"}, {"line": 0}, 5], "answer": "one"}',
  );
  assert.deepEqual(answer.findings, [{ line: 3, quote: 'a b', text: 't', hypothesis: null, supports: true }]);
  assert.deepEqual([answer.answer, answer.hypotheses], [['one'], []]);
  assert.throws(() => parseReply('{broken}'), /not valid JSON/);
  assert.throws(() => parseReply('no'), /no JSON/);
});

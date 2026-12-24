import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { JOURNAL_SUMMARIES_PAGE } from '../../core/src/contracts/journal-summaries.ts';
import { WORK_DEFAULTS } from '../../core/src/contracts/work-limits.ts';
import { numberedSources, withNumberedSources } from '../../core/src/graph/numbered-sources.ts';
import { journalWeek, periodKeyOf, weeksBefore } from '../../core/src/journal/journal-periods.ts';
import { journalSummariesTool } from '../../core/src/journal/journal-summaries-tool.ts';
import { ContentReview } from '../src/approvals/content-review/index.ts';
import { JournalSummaries } from '../src/journal-summaries/index.ts';
import { SummaryStore } from '../src/journal-summaries/summary-store.ts';
import { BackgroundQuestions } from '../src/providers/background-questions.ts';
import type { ConsultRequest, Provider } from '../src/providers/provider-types.ts';
import { readTools } from '../src/tools/graph-read-tools.ts';
import { PRIVATE_TAG, projectGraph, uuid } from './fixtures/project-graph.ts';

const TODAY = new Date(2026, 11, 24, 12).getTime();
const CHOICE = { provider: 'cloud', model: 'm' };
const SECRET = 'the surprise party';

/** Tells every line again, with its number. */
function retell({ question }: ConsultRequest): string {
  const lines = [...question.matchAll(/^\[(\d+)\] (?:· )*(.+)$/gmu)];
  return JSON.stringify({ points: lines.map(([, line, text]) => ({ text: `About ${text}`, lines: [Number(line)] })) });
}

async function journal({ words = [] as string[], reply = retell } = {}) {
  const graph = projectGraph();
  const day = (id: number, journalDay: number, notes: string[], tags: number[] = []): void => {
    graph.page(id, `Day ${journalDay}`, { journalDay, tags });
    notes.forEach((title, index) => {
      const isSecret = title.includes(SECRET);
      graph.put(id + 1 + index, title, {
        ...{ page: id, parent: id, order: `a${index}` },
        ...(isSecret ? { tags: [PRIVATE_TAG], refs: [PRIVATE_TAG] } : {}),
      });
    });
  };
  day(3000, 20261103, ['Chose oak for the floor', `Planned ${SECRET}`]);
  day(3010, 20261110, ['The plumber came']);
  day(3020, 20261215, ['Ordered the sink']);
  day(3030, 20261223, ['Still this week']);
  // The sample graph has another page for Nov 3.
  graph.logseq.byId.delete(210);
  graph.logseq.byId.delete(211);
  const { reader } = graph;
  reader.listPages = async () => [3000, 3010, 3020, 3030];
  const folder = await mkdtemp(join(tmpdir(), 'lsai-summaries-'));
  const requests: ConsultRequest[] = [];
  const provider = (id: 'cloud' | 'local'): Provider => ({
    ...{ id, label: id, locality: id },
    models: async () => [{ id: 'm', label: `${id} model`, efforts: [] }],
    runTurn: async () => ({ stopReason: 'end' }),
    complete: async (request) => {
      requests.push(request);
      return reply(request);
    },
  });
  const writes = {
    ...graph.dependencies,
    ...{ run: graph.logseq.run, graph: 'AI Sandbox', writeGraphs: ['AI Sandbox'], runDir: folder },
  };
  const file = join(folder, 'summaries.json');
  const questions = new BackgroundQuestions({
    ...{ tool: 'journal_summaries', providers: () => [provider('cloud'), provider('local')] },
    ...{ limits: async () => WORK_DEFAULTS, policy: graph.dependencies.policy },
    review: new ContentReview({ words: async () => words }),
  });
  const summaries = new JournalSummaries({
    ...{ writes, pages: reader, store: new SummaryStore(file), questions, now: () => TODAY },
  });
  const run = async (provider = 'cloud'): Promise<void> => {
    await summaries.start({ range: 'all', choice: { ...CHOICE, provider } });
    while (summaries.isBusy) await new Promise((resolve) => setTimeout(resolve, 5));
  };
  const titles = (): string[] => [...graph.logseq.byId.values()].map(({ title }) => title);
  const read = async (locality: 'cloud' | 'local', args = {}): Promise<string> =>
    (await journalSummariesTool(graph.dependencies).run(args, { locality })).text;
  return { ...graph, summaries, requests, run, titles, read, file };
}

test('weeks have ISO numbers and belong to the month of their Thursday', () => {
  assert.deepEqual(
    [20261224, 20270101, 20240229].map((day) => journalWeek(day).week.key),
    ['2026-W52', '2026-W53', '2024-W09'],
  );
  assert.equal(journalWeek(20270101).month.key, '2026-12');
  assert.equal(journalWeek(20261224).lastDay, 20261227);
  assert.equal(weeksBefore(20260101, 1), 20251225);
  for (const day of [20260105, 20261224, 20270101]) {
    const { week, month } = journalWeek(day);
    assert.equal(periodKeyOf(week.title)?.key, week.key);
    assert.equal(periodKeyOf(month.title)?.key, month.key);
  }
  assert.equal(periodKeyOf('Weekend in 2026'), null);
});

test('finished weeks and months are written newest first, with numbered links to the notes', async () => {
  const { summaries, run, titles, requests, logseq, file, read } = await journal();
  const estimate = await summaries.estimate({ range: 'all', choice: CHOICE });
  assert.deepEqual([estimate.weeks, estimate.months], [3, 1], 'December is not over, and neither is this week');
  await run();
  const state = await summaries.state();
  assert.deepEqual([state.weeks, state.months, state.problem], [3, 1, undefined]);
  assert.ok(titles().includes(`About Chose oak for the floor [1]([[${uuid(3001)}]])`));
  assert.ok(titles().includes('Week 45 of 2026, Nov 2 – Nov 8'));
  assert.ok(!titles().some((title) => title.includes('About Still this week')));
  assert.equal(requests.length, 4);
  assert.match(requests.at(-1)?.question ?? '', /\[1\] About Chose oak for the floor\n\[2\] About The plumber came/u);
  assert.doesNotMatch(await readFile(file, 'utf8'), /oak|plumber/u, 'the file holds no note text');

  const months = await read('cloud');
  assert.match(months, /November 2026\n- About About Chose oak for the floor {2}\[id:/u);
  assert.doesNotMatch(months, /Week 45|sink/u);
  const weeks = await read('cloud', { detail: 'weeks', from: '2026-12-01' });
  assert.match(weeks, /Week 51 of 2026[^]*Ordered the sink/u);
  assert.doesNotMatch(weeks, /oak/u);

  await run();
  assert.equal(requests.length, 4, 'nothing changed, so nothing is asked again');
  const page = [...logseq.byId.values()].filter(({ title }) => title === JOURNAL_SUMMARIES_PAGE);
  assert.equal(page.length, 1);
});

test('a changed day is summarized again, and a summary the user changed is left alone', async () => {
  const { run, titles, logseq } = await journal();
  await run();
  const note = logseq.byId.get(3011);
  assert.ok(note);
  note.title = 'The plumber came twice';
  const own = [...logseq.byId.values()].find(({ title }) => title.startsWith('About Ordered the sink'));
  assert.ok(own);
  own.title = 'My own words';
  const sink = logseq.byId.get(3021);
  assert.ok(sink);
  sink.title = 'Ordered two sinks';
  await run();
  const week = titles().filter((title) => title.startsWith('About The plumber came'));
  assert.deepEqual(week, [`About The plumber came twice [1]([[${uuid(3011)}]])`]);
  assert.ok(titles().includes('My own words'));
  assert.ok(!titles().some((title) => title.startsWith('About Ordered two sinks')));
});

test('a cloud model never gets a private note, and what a local model wrote from it stays local', async () => {
  const cloud = await journal();
  await cloud.run();
  assert.ok(!JSON.stringify(cloud.requests).includes(SECRET));

  const local = await journal();
  await local.run('local');
  assert.ok(local.titles().some((title) => title.startsWith(`About Planned ${SECRET}`)));
  assert.ok((await local.read('local')).includes(SECRET));
  assert.doesNotMatch(await local.read('cloud'), /party|oak/u);
});

test('a note that becomes private takes its summary and the month along, in every read', async () => {
  const { run, read, logseq, dependencies } = await journal();
  await run();
  assert.match(await read('cloud'), /oak/u);
  const note = logseq.byId.get(3001);
  assert.ok(note);
  note.tags = [PRIVATE_TAG];
  assert.doesNotMatch(await read('cloud'), /oak/u);
  assert.match(await read('local'), /oak/u);
  const getPage = readTools(dependencies).find(({ name }) => name === 'get_page');
  const page = await getPage?.run({ title: JOURNAL_SUMMARIES_PAGE, depth: 5 }, { locality: 'cloud' });
  assert.match(page?.text ?? '', /plumber/u);
  assert.doesNotMatch(page?.text ?? '', /oak/u);
});

test('lines with banned words are left out, and points without sources are dropped', async () => {
  const banned = await journal({ words: ['plumber'] });
  await banned.run();
  assert.ok(!JSON.stringify(banned.requests).includes('plumber'));

  const invented = await journal({
    reply: () => '{"points": [{"text": "Won the lottery", "lines": [99]}, {"text": "[[Link]] #tag", "lines": [1]}]}',
  });
  await invented.run();
  assert.ok(!invented.titles().some((title) => title.includes('lottery')));
  assert.ok(!invented.titles().some((title) => title.includes('#tag') || title.includes('[[Link]]')));
});

test('the daily run needs its switch, and reads the journal once a day', async () => {
  const { summaries, requests } = await journal();
  await summaries.runDaily();
  assert.equal(summaries.isBusy, false);
  await summaries.setDaily(CHOICE);
  await summaries.runDaily();
  while (summaries.isBusy) await new Promise((resolve) => setTimeout(resolve, 5));
  const asked = requests.length;
  assert.ok(asked > 0);
  await summaries.runDaily();
  assert.equal(summaries.isBusy, false);
  assert.equal((await summaries.state()).daily?.provider, 'cloud');
});

test('stopping ends the run and turns the daily one off', async () => {
  const { summaries, requests } = await journal();
  await summaries.setDaily(CHOICE);
  await summaries.start({ range: 'all', choice: CHOICE });
  await summaries.stopAll();
  const asked = requests.length;
  assert.equal(summaries.isBusy, false);
  assert.equal((await summaries.state()).daily, null);
  await summaries.runDaily();
  assert.equal(summaries.isBusy, false);
  assert.equal(requests.length, asked);
});

test('deleting takes away what was written, but nothing with words of the user', async () => {
  const { summaries, run, titles, logseq, put } = await journal();
  await run();
  const find = (start: string) => [...logseq.byId.values()].find(({ title }) => title.startsWith(start));
  const changed = find('About Ordered the sink');
  const line = find('About The plumber came');
  assert.ok(changed && line);
  changed.title = 'My own words';
  put(9_000, 'Call them again', { page: line.page as number, parent: line.id, order: 'a0' });
  await summaries.removeAll();
  const left = titles();
  for (const kept of ['My own words', 'Call them again', 'Chose oak for the floor', JOURNAL_SUMMARIES_PAGE]) {
    assert.ok(left.includes(kept), kept);
  }
  assert.ok(!left.some((title) => title.startsWith('About Chose oak') || title.startsWith('About About')));
  const state = await summaries.state();
  assert.deepEqual([state.weeks, state.months], [2, 0]);
});

test('numbered links name their notes, also after one was deleted', () => {
  const node = { title: withNumberedSources('Oak', [uuid(1), uuid(2)]), refs: [], tags: [] };
  assert.deepEqual(numberedSources(node as never), [uuid(1), uuid(2)]);
  assert.equal(numberedSources({ ...node, title: 'Oak [1](https://a.b)' } as never), null);
});

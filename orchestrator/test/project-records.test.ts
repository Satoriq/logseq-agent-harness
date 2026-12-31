import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { AppAccess } from '../../core/src/contracts/orchestrator-settings.ts';
import { openProjectTool } from '../../core/src/projects/open-project.ts';
import { projectOverview } from '../../core/src/projects/project-overview.ts';
import { writeTools } from '../src/tools/graph-write-tools/index.ts';
import type { ToolContext } from '../src/tools/tool-contracts/index.ts';
import { CAR, day, DECISIONS, fullGraph, GARDEN, JOURNAL, STATE, uuid } from './fixtures/project-graph.ts';
import type { ProjectGraph } from './fixtures/project-graph.ts';

const PAUSE = 740;
const REOPEN = 741;
const CORRECTION = 742;
const NO_PEAT = 641;

type Card = { title: string; target: string; text: string; warnings: readonly string[]; isAuto: boolean };

/** Tools of one chat of "Garden", with a click on Apply for every card unless a setting let it through. */
async function garden(options: { context?: Partial<ToolContext>; access?: AppAccess } = {}) {
  const graph = fullGraph();
  const { dependencies, logseq } = graph;
  const cards: Card[] = [];
  const tools = [
    openProjectTool(dependencies),
    ...writeTools({
      ...dependencies,
      ...{ run: logseq.run, graph: 'AI Sandbox', writeGraphs: ['AI Sandbox'] },
      runDir: await mkdtemp(join(tmpdir(), 'lsai-records-')),
      aiTagEnabled: async () => false,
      ...(options.access ? { appAccess: async () => options.access as AppAccess } : {}),
    }),
  ];
  const context: ToolContext = {
    ...{ locality: 'cloud', homeProject: uuid(GARDEN) },
    approve: async (card) => {
      const isAuto = card.auto === true && card.alwaysAsk !== true;
      const text = 'text' in card.body ? card.body.text : '';
      cards.push({ title: card.title, target: card.target, text, warnings: card.warnings, isAuto });
      return {
        view: { ...card, id: 'a', chatId: 'c', turnId: 't', createdAt: 0 },
        decision: { decision: 'apply', reason: isAuto ? 'auto' : 'user' },
      };
    },
    ...options.context,
  };
  const call = async (name: string, args: Record<string, unknown>): Promise<string> => {
    const tool = tools.find((candidate) => candidate.name === name);
    assert.ok(tool, name);
    return (await tool.run(args, context)).text;
  };
  const under = (parent: number): string[] =>
    [...logseq.byId.values()].filter((block) => block.parent === parent).map(({ title }) => title);
  const find = (title: string) => [...logseq.byId.values()].find((block) => block.title === title);
  return { ...graph, call, cards, under, find };
}

function addHistory({ garden: put }: ProjectGraph): void {
  const at = (month: number, date: number) => ({ created: day(month, date), updated: day(month, date) });
  put(PAUSE, 'Watering is paused', { parent: DECISIONS, order: 'b0', ...at(3, 3) });
  put(REOPEN, 'Watering is on again', { parent: DECISIONS, order: 'b1', ...at(5, 10) });
  put(7411, `Replaces: [[${uuid(PAUSE)}]]`, { parent: REOPEN, order: 'a0', refs: [PAUSE], ...at(5, 10) });
  put(CORRECTION, 'Watering was paused since February', { parent: DECISIONS, order: 'b2', ...at(6, 1) });
  put(7421, 'From: 2026-02-20', { parent: CORRECTION, order: 'a0', ...at(6, 1) });
  put(7422, `Corrects: [[${uuid(PAUSE)}]]`, { parent: CORRECTION, order: 'a1', refs: [PAUSE], ...at(6, 1) });
}

test('open_project as of a day keeps "known then" and "known today" apart, and names the correction', async () => {
  const project = await garden();
  addHistory(project);
  const text = await project.call('open_project', { as_of: '2026-04-01' });
  const [then = '', now = ''] = text.split('as known today');
  assert.match(then, /Decisions in force\n- .*No peat[^]*- Watering is paused {2}\(since 2026-03-03/);
  assert.match(then, /Corrected later\n\[id:.*\] was corrected on 2026-06-01/);
  assert.doesNotMatch(then, /on again/, 'nobody knew in April what happened in May');
  assert.match(now, /Watering was paused since February {2}\(since 2026-02-20/);
  assert.match(await project.call('open_project', { as_of: '2026-03-20' }), /Beds are empty/);
  assert.match(await project.call('open_project', { as_of: 'last spring' }).catch(String), /must be a day/);
});

test('the brief shows what holds now, with decisions noted on other pages, and says that older ones are left out', async () => {
  const project = await garden();
  addHistory(project);
  project.put(750, 'Decision', { name: 'decision', ident: 'user.class/Decision' });
  project.put(751, `No slug pellets [[${uuid(GARDEN)}]]`, {
    ...{ page: JOURNAL, parent: JOURNAL, order: 'z5', refs: [GARDEN], tags: [750], created: day(6, 3) },
  });
  project.put(752, 'Why: hedgehogs', { page: JOURNAL, parent: 751, order: 'a0' });
  const brief = await project.call('open_project', {});
  assert.match(brief, /Watering is on again/);
  assert.doesNotMatch(brief, /^- Watering is paused/m);
  assert.match(brief, /earlier ones that no longer hold, not shown/);
  assert.match(brief, /No slug pellets[^\n]*\n {2}- Why: hedgehogs/);
});

test('a decision goes on top with its facts, and only facts that were given', async () => {
  const { call, cards, under, find } = await garden();
  const text = 'Water only in the evening';
  assert.match(
    await call('record_in_project', {
      ...{ kind: 'decision', text, why: 'less\n- water is lost', decided: '2026-05-02' },
      replaces: uuid(NO_PEAT),
    }),
    /^Applied/,
  );
  assert.equal(cards[0]?.title, 'Save a decision');
  assert.match(cards[0]?.target ?? '', /under "Decisions" on page "Garden"/);
  const record = find(text);
  assert.equal(record?.parent, DECISIONS);
  assert.deepEqual(under(record?.id as number), [
    'Why: less - water is lost',
    'Decided: 2026-05-02',
    `Replaces: [[${uuid(NO_PEAT)}]]`,
  ]);
  assert.match(await call('record_in_project', { kind: 'decision', text: 'x', from: 'soon' }).catch(String), /a day/);
  assert.match(await call('record_in_project', { kind: 'mood', text: 'x' }).catch(String), /must be one of/);
});

test('saved without a card it says so, and does not push out what the user decided', async () => {
  const project = await garden({
    context: { client: 'codex' },
    access: { add: true, edit: false, delete: false, import: false },
  });
  await project.call('record_in_project', { kind: 'decision', text: 'Use peat', replaces: uuid(NO_PEAT) });
  assert.equal(project.cards[0]?.isAuto, true);
  assert.ok(project.under(project.find('Use peat')?.id as number).includes('Confirmed: no'));
  const brief = await project.call('open_project', {});
  assert.match(brief, /No peat/);
  assert.match(brief, /Use peat/);

  await project.call('record_in_project', { kind: 'state', text: 'Harvest is over' });
  assert.equal(project.cards[1]?.isAuto, false, 'a new state counts as an edit');
  assert.equal(project.find('Harvest is over')?.parent, STATE);
});

test('a record that quotes an old journal line was known from that day on', async () => {
  const { call, under, find } = await garden();
  await call('record_in_project', { kind: 'question', text: 'Who came by?', source: uuid(720) });
  const facts = under(find('Who came by?')?.id as number);
  assert.equal(facts[0], `Source: [[${uuid(720)}]]`);
  assert.match(facts[1] ?? '', /^Recorded: 2026-\d\d-\d\d$/);
});

test('the card for coming back names only what is confirmed, in force and open', async () => {
  const project = await garden();
  addHistory(project);
  project.garden(760, 'Use peat', { parent: DECISIONS, order: 'c0', created: day(7, 1) });
  project.garden(761, 'Confirmed: no', { parent: 760, order: 'a0' });
  const { reader, policy } = project.dependencies;
  const port = {
    pageByTitle: (title: string) => reader.pageByTitle(title),
    pageBlocksWithChainsComplete: (id: number) => reader.pageBlocks(id),
    byIds: (ids: readonly number[]) => reader.byIds([...ids]),
    childIds: (ids: readonly number[], kind: 'pages' | 'blocks') => reader.childIds([...ids], kind),
    childBlocks: (ids: readonly number[]) => reader.childBlocks([...ids]),
    backlinks: (id: number, limit: number) => reader.backlinks(id, limit),
  };
  const overview = await projectOverview({ reader: port as never, policy }, uuid(GARDEN));
  assert.deepEqual(
    overview.decisions.map(({ text, since }) => [text, since]),
    [
      ['Watering is on again', '2026-05-10'],
      ['No peat', '2026-02-01'],
    ],
  );
  assert.equal(overview.question?.text, 'Which compost?', 'a finished question is skipped');
});

test('an edit of a local model on a project page always gets a card that names its readers', async () => {
  const auto = { writes: true, edits: true, deletes: true };
  const edit = async (locality: 'local' | 'cloud', target: number) => {
    const { call, cards } = await garden({ context: { locality, auto } });
    await call('update_blocks', { edits: [{ uuid: uuid(target), content: 'Sell to Oksana' }] });
    return [cards[0]?.isAuto, /Cloud models get this page/.test(cards[0]?.warnings.join() ?? '')];
  };

  assert.deepEqual(await edit('local', NO_PEAT), [false, true]);
  assert.deepEqual(await edit('cloud', NO_PEAT), [true, false]);
  assert.deepEqual(await edit('local', 712), [false, false], 'cloud models read any open page, so it asks there too');
  assert.deepEqual(await edit('cloud', 712), [true, false]);
});

test('a task goes to the end of the list, or to its top when the field’s rule wants the newest first', async () => {
  const { call, logseq, find } = await garden();
  const written = (content: string) =>
    logseq.calls.find(({ command, options }) => command.join(' ') === 'upsert block' && options?.content === content);

  await call('create_task', { content: 'Buy string' });
  await call('create_task', { content: 'Buy pots', position: 'first-child' });
  assert.equal(written('Buy string')?.options?.pos, 'last-child');
  assert.equal(written('Buy pots')?.options?.pos, 'first-child');
  assert.equal(find('Buy pots')?.status, 'Todo');
  assert.equal(find('Buy pots')?.parent, 660);
  assert.match(await call('create_task', { content: 'x', position: 'after' }).catch(String), /needs "parent_uuid"/);
});

test('without a place, tasks and notes go to the project; without a project a place is still needed', async () => {
  const { call, find, cards } = await garden();
  assert.match(await call('create_task', { content: 'Buy string' }), /^Applied/);
  assert.equal(find('Buy string')?.parent, 660);
  assert.match(await call('insert_blocks', { markdown: '- Bees came' }), /^Applied/);
  assert.match(cards[1]?.target ?? '', /under "Notes" on page "Garden"/);
  assert.equal(find('Bees came')?.parent, find('Notes')?.id, 'the missing heading was made');

  const plain = await garden({ context: { homeProject: undefined } });
  assert.match(await plain.call('create_task', { content: 'x' }).catch(String), /exactly one of/);
  assert.match(await plain.call('record_in_project', { kind: 'idea', text: 'x' }).catch(String), /has no project/);
  assert.match(await plain.call('record_in_project', { kind: 'idea', text: 'Sell it', project: 'Car' }), /^Applied/);
  assert.equal(plain.find('Related ideas')?.parent, CAR);
  assert.match(
    await plain.call('record_in_project', { kind: 'idea', text: 'x', project: 'People' }).catch(String),
    /no project "People"/,
  );
});

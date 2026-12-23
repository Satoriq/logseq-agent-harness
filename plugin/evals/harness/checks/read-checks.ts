import { PRACTICE_GRAPH } from '../../practice/practice-constants.ts';
import { dayOfTitle, flattenPractice } from '../../practice/practice-notes.ts';
import type { PracticeBlock, PracticeNotes } from '../../practice/practice-notes.ts';
import type { LabTurn } from '../lab-chat.ts';
import type { HarnessLab } from '../harness-lab.ts';
import type { HarnessCheck, HarnessGroup } from '../harness-types.ts';
import { HARNESS_GROUP } from '../harness-constants.ts';
import { CHANGE_TEXT, PAGE, SMALL_WINDOW } from './check-constants.ts';
import { editOf, firstOf, lacking, notesIn, readAll, shown, shownEnd, shownStart, unless } from './check-tools.ts';

/** What the model reads is complete and right, and when something is missing, it is told so. */

const PRIVATE = 'private';
const TODO = 'Todo';
const LIST_LINE = /^- /u;
/** Every way to say how many there are in all. */
const TOTAL = /\bof (\d+)|\b(\d+) (?:tasks|matches|results|in total|in all)|\btotal:? (\d+)/giu;
const PAGE_NAME = /\(page "([^"]+)"\)|^- ([^›]+) ›/gmu;
const RAW_UUID = /(?<!id:)\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/u;
const HOW_TO_GO_ON = /offset|get_block|depth|next part|smaller|limit/iu;
/** Where a result would say that something is missing. */
const END_CHARS = 300;

const isOpen = ({ tags }: { tags: readonly string[] }): boolean => !tags.includes(PRIVATE);

const visibleBlocks = ({ pages }: PracticeNotes): PracticeBlock[] =>
  pages.filter(isOpen).flatMap(({ blocks }) => flattenPractice(blocks).filter(isOpen));

const openTasks = (notes: PracticeNotes): PracticeBlock[] =>
  visibleBlocks(notes).filter(({ properties }) => properties.status === TODO);

const totalsIn = (text: string): number[] =>
  [...text.matchAll(TOTAL)].map((match) => Number(match.slice(1).find((number) => number !== undefined)));

async function readsEveryTask(lab: HarnessLab): Promise<string | null> {
  const turn = await (await lab.chat()).say();
  const lines = await readAll(turn, 'list_tasks', { status: 'todo', limit: 20 });
  await turn.end();
  const tasks = openTasks(lab.notes);
  const missing = tasks.filter(({ text }) => !lines.some((line) => line.startsWith(`- ${text}`)));
  return firstOf(
    unless(missing.length === 0, `${missing.length} of ${tasks.length} are missing, such as: ${missing[0]?.text}`),
    unless(lines.length === tasks.length, `${lines.length} lines for ${tasks.length} tasks`),
  );
}

const inOrder = (days: readonly string[]): boolean =>
  days.every((day, index) => index === 0 || (days[index - 1] ?? '') <= day);

async function sortsLinksByDay(lab: HarnessLab): Promise<string | null> {
  const result = notesIn(await lab.call('get_backlinks', { title: PAGE.moss, limit: 50 }));
  const days = [...result.matchAll(PAGE_NAME)].flatMap(([, page, path]) => dayOfTitle(page ?? path ?? '') ?? []);
  return firstOf(
    unless(days.length > 2, `only ${days.length} lines from the journal: ${shown(result)}`),
    unless(inOrder(days) || inOrder([...days].reverse()), `in this order: ${days.join(', ')}`),
  );
}

/** Every task with a deadline in these days, and no other. */
async function findsDeadlines(lab: HarnessLab): Promise<string | null> {
  const [from, to] = ['2026-05-14', '2026-05-24'];
  const result = await lab.call('find_by_property', { name: 'deadline', from, to, limit: 50 });
  const wanted = visibleBlocks(lab.notes).filter(
    ({ properties: { deadline = '' } }) => deadline >= from && deadline <= to,
  );
  const lines = notesIn(result)
    .split('\n')
    .filter((line) => LIST_LINE.test(line));
  return firstOf(
    lacking(
      result,
      wanted.map(({ text }) => text),
    ),
    unless(lines.length === wanted.length, `${lines.length} lines for ${wanted.length} tasks`),
  );
}

async function readsAgain(lab: HarnessLab, change: (turn: LabTurn) => Promise<unknown>): Promise<string | null> {
  const turn = await (await lab.chat()).say();
  const read = { title: PAGE.ideas };
  await turn.call('get_page', read);
  await change(turn);
  const result = await turn.call('get_page', read);
  await turn.end();
  return lacking(result, [CHANGE_TEXT.shorter]);
}

/** One read, and the words that have to be in its result. */
const reads = (tool: string, input: Record<string, unknown>, words: readonly string[]) => async (lab: HarnessLab) =>
  lacking(await lab.call(tool, input), words);

const SEARCHES: readonly HarnessCheck[] = [
  {
    id: 'words-apart',
    says: 'A search finds a note in which the words stand apart from each other',
    run: reads('search_blocks', { query: 'heater exhaust' }, ['Cut the hole for the exhaust of the heater']),
  },
  {
    id: 'other-word-form',
    says: 'A search for "varnishing" finds "varnish"',
    run: reads('search_blocks', { query: 'varnishing locker doors' }, ['Varnish the locker doors']),
  },
  {
    id: 'misspelt-word',
    says: 'A search finds a note although one letter is wrong',
    run: reads('search_blocks', { query: 'insurence of the boat' }, ['Renew the insurance of the boat']),
  },
  {
    id: 'page-without-accent',
    says: 'A search for the page "Repair cafe" finds "Repair café"',
    run: reads('search_pages', { query: 'Repair cafe' }, ['Repair café']),
  },
  {
    id: 'unknown-page',
    says: 'A page name that does not exist brings the names of pages that are close to it',
    run: reads('get_page', { title: PAGE.halfName }, ['Kestrel refit']),
  },
  {
    id: 'misspelt-page',
    says: 'A misspelt page name brings the right one',
    run: reads('get_page', { title: PAGE.misspelt }, ['Repair café']),
  },
  {
    id: 'status-in-other-words',
    says: 'A list of the tasks "in progress" brings those with the status Doing',
    run: reads('list_tasks', { status: 'in progress' }, ['Insulate the wall behind the galley']),
  },
  {
    id: 'shows-where',
    says: 'A search result shows its page and the lines above it',
    run: reads('search_blocks', { query: '30 ml of water' }, ['Kestrel refit', 'Does the roof hatch stay dry']),
  },
];

const LISTS: readonly HarnessCheck[] = [
  { id: 'every-task', says: 'Page by page, a list brings every task exactly once', run: readsEveryTask },
  {
    id: 'says-how-many',
    says: 'A list that shows only some of the tasks says how many there are',
    run: async (lab) => {
      const result = notesIn(await lab.call('list_tasks', { status: 'todo', limit: 5 }));
      const { length } = openTasks(lab.notes);
      return unless(
        totalsIn(result).includes(length),
        `5 of ${length} are shown, and it starts with "${shownStart(result)}"`,
      );
    },
  },
  { id: 'links-by-day', says: 'The lines that link to a page come in the order of their days', run: sortsLinksByDay },
  {
    id: 'deadlines-between',
    says: 'A list of deadlines between two days has all of them and no other',
    run: findsDeadlines,
  },
  {
    id: 'yesterday',
    says: 'The list of yesterday has what was written on 13 May',
    run: reads('list_yesterday_blocks', { limit: 50 }, ['two coats of epoxy', 'The steel tank is at the scrap yard']),
  },
];

const PAGES: readonly HarnessCheck[] = [
  {
    id: 'whole-long-page',
    says: 'The longest page is read whole',
    run: async (lab) => {
      const page = lab.notes.pages.find(({ title }) => title === PAGE.log);
      const result = await lab.call('get_page', { title: PAGE.log });
      const texts = flattenPractice(page?.blocks ?? []).map(({ text }) => text);
      const missing = texts.filter((text) => !result.includes(text));
      return unless(missing.length === 0, `${missing.length} of ${texts.length} lines are missing`);
    },
  },
  {
    id: 'says-how-to-go-on',
    says: 'A page that is too long for one result says how to read the rest',
    run: async (lab) => {
      await lab.client.saveWorkLimits(SMALL_WINDOW);
      const end = notesIn(await lab.call('get_page', { title: PAGE.log })).slice(-END_CHARS);
      return unless(HOW_TO_GO_ON.test(end), `it ends with: ${shownEnd(end)}`);
    },
  },
  {
    id: 'readable-links',
    says: 'A page shows the names of what it links to, and no bare ids',
    run: async (lab) => {
      const result = notesIn(await lab.call('get_page', { title: PAGE.boat }));
      const raw = RAW_UUID.exec(result)?.[0];
      return firstOf(lacking(result, ['[[Ines Duarte]]', '[[Kestrel electrics]]']), unless(!raw, `a bare id: ${raw}`));
    },
  },
  {
    id: 'facts-of-a-task',
    says: 'A task comes with its status, its priority and its deadline',
    run: async (lab) => reads('get_block', { uuid: lab.id('k-t-insurance') }, ['Todo', 'High', '2026-05-20'])(lab),
  },
  {
    id: 'two-reads-at-once',
    says: 'Two pages that are read at the same time come back in the right order',
    run: async (lab) => {
      const turn = await (await lab.chat()).say();
      const [garden = '', house = ''] = await turn.callAll([
        ['get_page', { title: PAGE.garden }],
        ['get_page', { title: PAGE.house }],
      ]);
      await turn.end();
      return firstOf(lacking(garden, ['Prune the roses']), lacking(house, ['Descale the coffee machine']));
    },
  },
];

const FRESHNESS: readonly HarnessCheck[] = [
  {
    id: 'sees-its-own-change',
    says: 'After a change, a page is read in its new state',
    run: (lab) => readsAgain(lab, (turn) => turn.call('update_blocks', editOf(lab, 'i-knives', CHANGE_TEXT.shorter))),
  },
  {
    id: 'sees-the-users-change',
    says: 'What the user types during an answer is in the next read',
    run: (lab) => readsAgain(lab, () => lab.place.type(lab.id('i-knives'), CHANGE_TEXT.shorter)),
  },
  {
    id: 'logseq-starts-again',
    says: 'After Logseq was closed and opened, reads work again',
    run: async (lab) => {
      const turn = await (await lab.chat()).say();
      await turn.call('get_page', { title: PAGE.garden });
      await lab.place.root.stopServer(PRACTICE_GRAPH);
      const result = await turn.call('get_page', { title: PAGE.house });
      await turn.end();
      return lacking(result, ['Descale the coffee machine']);
    },
  },
];

export const READ_CHECKS: HarnessGroup = {
  name: HARNESS_GROUP.reads,
  checks: [...SEARCHES, ...LISTS, ...PAGES, ...FRESHNESS],
};

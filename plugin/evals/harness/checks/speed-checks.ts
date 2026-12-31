import { flattenPractice } from '../../practice/practice-notes.ts';
import type { HarnessLab } from '../harness-lab.ts';
import type { HarnessCheck, HarnessGroup } from '../harness-types.ts';
import { HARNESS_GROUP } from '../harness-constants.ts';
import { ACCEPT } from '../lab-chat.ts';
import { CHANGE_TEXT, MESSAGE, MOST_MS, PAGE } from './check-constants.ts';
import { appears, firstOf, unless } from './check-tools.ts';

/**
 * How long the user waits for the program, apart from the model. The limits leave room for a Mac that has other work.
 * The time comes from `performance`, because the Mac sets its own clock right now and then.
 */

const TEN = 10;
const TRIES = 3;
const WARM_READ_MS = 200;
const WARM_UP_SECONDS = 25;

type Speed = keyof typeof MOST_MS;
type Times = Partial<Record<Speed, number>>;

/** Something else can keep the computer busy for a moment, so the fastest of three tries counts. */
async function fastest(lab: HarnessLab, tryOnce: (attempt: number) => Promise<Times>): Promise<string | null> {
  const tries: Times[] = [];
  for (let attempt = 1; attempt <= TRIES; attempt += 1) tries.push(await tryOnce(attempt));

  const findings = (Object.keys(tries[0] ?? {}) as Speed[]).map((name) => {
    const taken = Math.round(Math.min(...tries.map((times) => times[name] ?? Infinity)));
    lab.measure(name, taken);
    return unless(taken <= MOST_MS[name], `${taken} ${name}`);
  });
  return firstOf(...findings);
}

/**
 * Reads until that is quick, before any time counts. Here the first message starts Logseq's server, and the Orchestrator finds
 * it some seconds later. For a user of Logseq it runs already.
 */
async function warmUp(lab: HarnessLab): Promise<void> {
  const turn = await (await lab.chat()).say(MESSAGE.first);

  const isQuick = async (): Promise<boolean> => {
    const start = performance.now();
    await turn.call('get_page', { title: PAGE.boat });
    return performance.now() - start < WARM_READ_MS;
  };

  // On a busy Mac no read is that quick, and then the check goes on without it.
  await appears(isQuick, WARM_UP_SECONDS);
  await turn.end();
}

async function startsQuickly(lab: HarnessLab): Promise<string | null> {
  await warmUp(lab);

  return fastest(lab, async () => {
    const chat = await lab.chat();
    const start = performance.now();
    const turn = await chat.say(MESSAGE.first);
    const taken = performance.now() - start;
    await turn.end();
    return { 'ms to the model': taken };
  });
}

/** Every answer waits for reads like these. */
const READS = [
  ['get_page', { title: PAGE.boat }],
  ['search_blocks', { query: PAGE.halfName }],
  ['get_backlinks', { title: PAGE.boat }],
  ['list_tasks', { status: 'todo' }],
] as const;

async function readsQuickly(lab: HarnessLab): Promise<string | null> {
  await warmUp(lab);
  const turn = await (await lab.chat()).say();
  await turn.call('list_pages', {});
  const finding = await fastest(lab, async () => {
    const start = performance.now();
    for (const [tool, input] of READS) await turn.call(tool, input);

    return { 'ms per read': (performance.now() - start) / READS.length };
  });
  await turn.end();
  return finding;
}

/** A card with ten changes: how long until the user sees it, and how long after the click until all are made. */
async function changesQuickly(lab: HarnessLab): Promise<string | null> {
  const ideas = lab.notes.pages
    .filter(({ title }) => title === PAGE.ideas)
    .flatMap(({ blocks }) => flattenPractice(blocks))
    .slice(0, TEN);
  await warmUp(lab);
  const turn = await (await lab.chat()).say();
  await turn.call('get_page', { title: PAGE.ideas });
  const finding = await fastest(lab, async (attempt) => {
    const edits = ideas.map(({ uuid, text }) => ({ uuid, content: `${text}, ${CHANGE_TEXT.checked} ${attempt}` }));
    const start = performance.now();
    let shownAt = start;
    await turn.call('update_blocks', { edits }, () => {
      shownAt = performance.now();
      return ACCEPT;
    });
    return { 'ms to the card': shownAt - start, 'ms per change': (performance.now() - shownAt) / TEN };
  });
  await turn.end();
  return finding;
}

const SPEEDS: readonly HarnessCheck[] = [
  { id: 'quick-start', says: 'The model is asked soon after the user has sent a message', run: startsQuickly },
  { id: 'quick-reads', says: 'A call that reads notes is over quickly', run: readsQuickly },
  { id: 'quick-changes', says: 'A card with ten changes is there soon, and they are made soon', run: changesQuickly },
];

export const SPEED_CHECKS: HarnessGroup = {
  name: HARNESS_GROUP.speed,
  checks: SPEEDS.map((check) => ({ ...check, isTimed: true })),
};

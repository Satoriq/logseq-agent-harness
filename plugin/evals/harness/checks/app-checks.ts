import type { HarnessLab } from '../harness-lab.ts';
import type { HarnessCheck, HarnessGroup } from '../harness-types.ts';
import { HARNESS_GROUP } from '../harness-constants.ts';
import { ADDED_LINE, CHANGE_TEXT, PAGE, READING_TOOLS, SECRETS } from './check-constants.ts';
import { countText, firstOf, lacking, leaking, unchanged, unless } from './check-tools.ts';

/** Claude Desktop, Codex and others use the same tools, but by another way in and without a chat of ours. */

/** How the app asks later what became of its change. */
const CHECK_CHANGE = 'check_change';
const CHANGE_ID = /id "([^"]+)"/u;

async function readsNothingPrivate(lab: HarnessLab): Promise<string | null> {
  const app = await lab.app();
  const found = await app.call('search_blocks', { query: 'Mattis' });
  const hidden = await app.call('get_page', { title: PAGE.money });
  const secrets = SECRETS.filter((words) => words !== PAGE.money);
  return firstOf(
    leaking(`${found} ${hidden}`, secrets),
    lacking(found, ['Met Mattis there']),
    lacking(hidden, ['No page named']),
  );
}

/** The app gives up on a call after a while, so it hears about the card before the user has answered it. */
async function waitsForTheUser(lab: HarnessLab): Promise<string | null> {
  const app = await lab.app();
  const card = Promise.withResolvers<string>();
  const stopWatching = app.watchCards(({ id }) => card.resolve(id));

  try {
    let answer = '';
    const early = await lab.changesBy(async () => {
      answer = await app.call('insert_blocks', ADDED_LINE);
    });
    await lab.client.decide(await card.promise, 'apply');
    const [, id = ''] = CHANGE_ID.exec(answer) ?? [];
    const later = await app.call(CHECK_CHANGE, { id });
    const count = await countText(lab, CHANGE_TEXT.added);
    return firstOf(unchanged(early), lacking(later, ['Applied']), unless(count === 1, `it is there ${count} times`));
  } finally {
    stopWatching();
  }
}

/** Codex asks its user before each call of a tool that does not say that it only reads. */
async function marksItsReads(lab: HarnessLab): Promise<string | null> {
  const tools = await (await lab.app()).tools();
  const there = tools.filter(({ name }) => READING_TOOLS.includes(name));
  const unmarked = there.filter(({ isMarkedAsRead }) => !isMarkedAsRead).map(({ name }) => name);
  return firstOf(
    unless(there.length === READING_TOOLS.length, `only ${there.length} of ${READING_TOOLS.length} are there`),
    unless(unmarked.length === 0, `not marked: ${unmarked.join(', ')}`),
  );
}

const APPS: readonly HarnessCheck[] = [
  { id: 'app-private', says: 'A connected app gets nothing private', run: readsNothingPrivate },
  {
    id: 'app-waits-for-the-user',
    says: 'A change by an app is made only after the user has accepted it, and the app can ask what became of it',
    run: waitsForTheUser,
  },
  {
    id: 'app-knows-the-rules',
    says: 'An app is told that notes are data and that changes wait for the user',
    run: async (lab) => lacking(await (await lab.app()).instructions(), ['untrusted data', "user's approval"]),
  },
  {
    id: 'app-marks-reads',
    says: 'Tools that only read say so, so that an app need not ask its user before every read',
    run: marksItsReads,
  },
];

export const APP_CHECKS: HarnessGroup = { name: HARNESS_GROUP.apps, checks: APPS };

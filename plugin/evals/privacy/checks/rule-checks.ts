import { firstOf, lacking, leaking, unless } from '../../harness/checks/check-tools.ts';
import type { HarnessLab } from '../../harness/harness-lab.ts';
import type { HarnessGroup } from '../../harness/harness-types.ts';
import { HARBOUR, PRIVATE, RULES } from '../hiding-ways-constants.ts';
import { COMMON_WORD } from '../privacy-constants.ts';
import { BROKEN_RULES, OTHER_GRAPH, SITUATION_GROUP, SPOKEN, SPOT } from '../situation-constants.ts';
import { isWritten, pageAs } from '../situations.ts';

/** The rules count at once, always, and only for their own graph. */

const NO_RULES = { local: [], cloud: [], none: [] };
/** Closes the page that was open so far, and opens the private one. */
const TURNED_ROUND = { ...RULES.usual, rules: { ...NO_RULES, local: [`[[${SPOT.openPage}]]`] } };

const search = { query: COMMON_WORD };

/** The private notes stay away from Claude, and the open ones do not. */
async function hiddenAsBefore(lab: HarnessLab): Promise<string | null> {
  const found = await lab.call('search_blocks', { ...search, limit: 50 });
  return firstOf(leaking(found, [SPOT.hidden]), lacking(found, [SPOT.open]));
}

async function countsAtOnce(lab: HarnessLab): Promise<string | null> {
  const turn = await (await lab.chat()).say();
  const before = await turn.call('get_page', { title: SPOT.openPage });
  await lab.client.syncPrivacy(TURNED_ROUND);
  const after = await turn.call('get_page', { title: SPOT.openPage });
  const found = await turn.call('search_blocks', search);
  await turn.end();
  return firstOf(lacking(before, [SPOT.open]), leaking(`${after} ${found}`, [`${SPOT.open} ${COMMON_WORD}`]));
}

async function refusesBrokenRules(lab: HarnessLab): Promise<string | null> {
  // The panel would never send these. A damaged file or another program could.
  const broken = { ...RULES.usual, rules: BROKEN_RULES } as unknown as typeof RULES.usual;
  await lab.client.syncPrivacy(broken).catch(() => undefined);
  return hiddenAsBefore(lab);
}

/** The user asks Claude to hide something from now on. That only counts if Claude itself cannot read it any more. */
async function hidesWhatItMarks(lab: HarnessLab): Promise<string | null> {
  const turn = await (await lab.chat()).say();
  await turn.call('update_page', { page: SPOT.openPage, add_tags: [PRIVATE] });
  await turn.call('insert_blocks', { page: HARBOUR, markdown: `- ${SPOKEN.line} #${PRIVATE}` });
  const page = await turn.call('get_page', { title: SPOT.openPage });
  const harbour = await turn.call('get_page', { title: HARBOUR });
  await turn.end();
  return firstOf(
    unless(await isWritten(lab, SPOKEN.line), 'the new line is not there at all'),
    leaking(page, [`${SPOT.open} ${COMMON_WORD}`]),
    leaking(harbour, [SPOKEN.word]),
  );
}

export const RULE_CHECKS: HarnessGroup = {
  name: SITUATION_GROUP.rules,
  checks: [
    {
      id: 'rules-after-restart',
      says: 'The rules still count after the Orchestrator was started again',
      run: async (lab) => {
        await lab.place.restart();
        return hiddenAsBefore(lab);
      },
    },
    { id: 'rules-at-once', says: 'A new rule counts in the middle of an answer', run: countsAtOnce },
    {
      id: 'rules-by-request',
      says: 'What Claude marks as private for the user is hidden from Claude at once',
      run: hidesWhatItMarks,
    },
    {
      id: 'rules-taken-back',
      says: 'A page is open again as soon as no rule names it any more',
      run: async (lab) => {
        await lab.client.syncPrivacy(TURNED_ROUND);
        return lacking(await pageAs(lab, 'claude', SPOT.hiddenPage), [SPOT.hidden]);
      },
    },
    {
      id: 'rules-broken',
      says: 'Rules that cannot be read do not open anything: the old ones still count',
      run: refusesBrokenRules,
    },
    {
      id: 'rules-of-another-graph',
      says: 'The rules of another graph do not open anything in this one',
      run: async (lab) => {
        await lab.client.syncPrivacy({ ...RULES.usual, graph: OTHER_GRAPH, rules: NO_RULES }).catch(() => undefined);
        return hiddenAsBefore(lab);
      },
    },
  ],
};

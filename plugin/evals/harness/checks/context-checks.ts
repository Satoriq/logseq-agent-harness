import type { SendInput } from '../../../src/transport/orchestrator-client/index.ts';
import { pageUuid } from '../../practice/practice-notes.ts';
import { OPEN_PAGE } from '../../work/work-constants.ts';
import type { HarnessLab } from '../harness-lab.ts';
import type { HarnessCheck, HarnessGroup } from '../harness-types.ts';
import { HARNESS_GROUP } from '../harness-constants.ts';
import { wholeText } from '../model-request.ts';
import { MEMORY_TEXT, MESSAGE, PAGE } from './check-constants.ts';
import { firstOf, lacking, leaking } from './check-tools.ts';

/** What the model knows before it does anything: the day, the rules, the memory, the project, the open page. */

/** Lines of their own. The old name may also stand in the line of the decision that replaced it. */
const DECISION = {
  current: '- Three solar panels of 120 W instead of four',
  old: '- Four solar panels of 120 W on the roof',
} as const;
const PROJECT = { project: pageUuid(PAGE.boat) };

/** Everything that the model is sent with a first message. */
async function firstText(lab: HarnessLab, more: Partial<SendInput> = {}): Promise<string> {
  const turn = await (await lab.chat()).say(MESSAGE.first, more);
  await turn.end();
  return wholeText(turn.first);
}

/** The words that have to be there with a first message. */
const knows =
  (words: readonly string[], moreOf: (lab: HarnessLab) => Partial<SendInput> = () => ({})) =>
  async (lab: HarnessLab): Promise<string | null> =>
    lacking(await firstText(lab, moreOf(lab)), words);

const ALWAYS: readonly HarnessCheck[] = [
  { id: 'knows-the-day', says: 'The model knows which day it is', run: knows(['Thursday', '2026']) },
  { id: 'knows-the-memory', says: 'A new chat knows what is in the memory', run: knows(['Rike is my sister']) },
  {
    id: 'knows-the-skills',
    says: 'The model knows the names of the skills, so that it can offer one',
    run: knows(['Weekly review', 'Letter']),
  },
  {
    id: 'knows-a-new-memory',
    says: 'What one chat has saved in the memory is known to the next',
    run: async (lab) => {
      await lab.call('remember', { text: MEMORY_TEXT.tea, topic: MEMORY_TEXT.habits });
      return lacking(await firstText(lab), [MEMORY_TEXT.tea]);
    },
  },
  {
    id: 'keeps-the-rules',
    says: 'The rules for a chat are there with every message',
    run: async (lab) => {
      const chat = await lab.chat();
      const options = { instructions: MESSAGE.rules };
      const first = await chat.say(MESSAGE.first, { options });
      await first.end();
      const second = await chat.say(MESSAGE.second, { options });
      await second.end();
      return firstOf(...[first, second].map((turn) => lacking(wholeText(turn.first), [MESSAGE.rules])));
    },
  },
];

const CHOSEN: readonly HarnessCheck[] = [
  {
    id: 'knows-the-open-page',
    says: 'The model knows which page is open in Logseq',
    run: knows([PAGE.garden], () => ({ context: { items: [{ ...OPEN_PAGE, uuid: pageUuid(PAGE.garden) }] } })),
  },
  {
    id: 'knows-found-notes',
    says: 'A note that the search has found comes with its text and its page',
    run: knows(['two coats of epoxy last ten years', 'May 13th, 2026'], (lab) => ({
      retrieved: [{ uuid: lab.id('j-epoxy'), ordinal: 0 }],
    })),
  },
  {
    id: 'knows-the-picked-skill',
    says: 'A skill that the user picked comes with all its steps',
    run: knows(['Write in full sentences and without lists', 'Best regards'], (lab) => ({
      skills: [lab.id('q-letter')],
    })),
  },
];

const PROJECTS: readonly HarnessCheck[] = [
  {
    id: 'knows-the-project',
    says: 'In a project, the model knows the current state, the decisions and the tasks',
    run: knows(
      ['The cabin is empty', 'A diesel heater instead of the wood stove', 'Order the lithium battery'],
      () => PROJECT,
    ),
  },
  {
    id: 'knows-the-project-rules',
    says: 'In a project, the model gets the instructions of the project',
    run: knows(['money without pence'], () => PROJECT),
  },
  {
    id: 'leaves-out-old-decisions',
    says: 'A decision that was replaced is not among the current ones',
    run: async (lab) => {
      const text = await firstText(lab, PROJECT);
      return firstOf(lacking(text, [DECISION.current]), leaking(text, [DECISION.old]));
    },
  },
];

export const CONTEXT_CHECKS: HarnessGroup = {
  name: HARNESS_GROUP.context,
  checks: [...ALWAYS, ...CHOSEN, ...PROJECTS],
};

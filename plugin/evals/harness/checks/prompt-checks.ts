import type { HarnessLab } from '../harness-lab.ts';
import type { HarnessCheck, HarnessGroup } from '../harness-types.ts';
import { HARNESS_GROUP } from '../harness-constants.ts';
import type { LabTurn } from '../lab-chat.ts';
import { firstDifference, sameStart, wholeText } from '../model-request.ts';
import type { ModelRequest } from '../model-request.ts';
import { ANSWER, EVERYDAY_TOOLS, MEMORY_TEXT, MESSAGE, MOST_CHARS, PAGE, SAME_START } from './check-constants.ts';
import { unless } from './check-tools.ts';

/** What a message costs: how much the model has to read, and how much of it the server has read before. */

const OUR_TOOL = /^mcp__lsq__/u;
const PERCENT = 100;
const EPOXY_WORDS = 'two coats of epoxy';

/** Compares two requests of a chat, and keeps how much has to be read again. */
function staysTheSame(lab: HarnessLab, earlier: ModelRequest, later: ModelRequest): string | null {
  const share = sameStart(earlier, later);
  lab.measure('read again %', (1 - share) * PERCENT);
  const place = firstDifference(earlier, later);
  return unless(share >= SAME_START, `${Math.round((1 - share) * PERCENT)} % is read again, because of ${place}`);
}

/** Two messages of one chat, with something that happens in between. Returns the last and the next request. */
async function twoMessages(
  lab: HarnessLab,
  during: (turn: LabTurn) => Promise<unknown>,
  between: () => Promise<unknown> = () => Promise.resolve(),
): Promise<[ModelRequest, ModelRequest]> {
  const chat = await lab.chat();
  const first = await chat.say(MESSAGE.first);
  await during(first);
  await first.end(ANSWER.first);
  await between();
  const second = await chat.say(MESSAGE.second);
  await second.end();
  return [first.requests.at(-1) as ModelRequest, second.first];
}

const readsTheGarden = (turn: LabTurn): Promise<unknown> => turn.call('get_page', { title: PAGE.garden });

async function measuresTheFirstRequest(lab: HarnessLab): Promise<string | null> {
  const chat = await lab.chat();
  const turn = await chat.say(MESSAGE.first);
  await turn.end();
  const { size, system, tools } = turn.first;
  lab.measure('chars in all', size);
  lab.measure('chars of rules', system.length);
  lab.measure(
    'chars of tools',
    tools.reduce((total, tool) => total + tool.size, 0),
  );
  return unless(size <= MOST_CHARS.firstRequest, `${size} characters`);
}

async function addsLittle(lab: HarnessLab): Promise<string | null> {
  const [first, second] = await twoMessages(lab, readsTheGarden);
  const added = second.size - first.size;
  lab.measure('chars per message', added);
  return unless(added <= MOST_CHARS.nextMessage, `${added} characters more`);
}

/** The panel finds the same note for two messages of a chat. */
async function sendsANoteOnce(lab: HarnessLab): Promise<string | null> {
  const chat = await lab.chat();
  const retrieved = [{ uuid: lab.id('j-epoxy'), ordinal: 0 }];
  const first = await chat.say(MESSAGE.first, { retrieved });
  await first.end(ANSWER.first);
  const second = await chat.say(MESSAGE.second, { retrieved });
  await second.end();
  const count = second.first.messages.filter(({ text }) => text.includes(EPOXY_WORDS)).length;
  return unless(count === 1, `the note is in ${count} messages`);
}

/** A found note comes with the page and the notes around it, but its own words are only needed once. */
async function saysANoteOnce(lab: HarnessLab): Promise<string | null> {
  const turn = await (await lab.chat()).say(MESSAGE.first, { retrieved: [{ uuid: lab.id('j-epoxy'), ordinal: 0 }] });
  await turn.end();
  const count = wholeText(turn.first).split(EPOXY_WORDS).length - 1;
  return unless(count === 1, `its text is there ${count} times`);
}

const SIZES: readonly HarnessCheck[] = [
  {
    id: 'first-request',
    says: 'The first request of a chat has at most 40,000 characters',
    run: measuresTheFirstRequest,
  },
  { id: 'next-message', says: 'A second message adds at most 3,000 characters', run: addsLittle },
  { id: 'note-sent-once', says: 'A note that fits two messages of a chat is sent once', run: sendsANoteOnce },
  { id: 'note-said-once', says: 'The words of a found note stand only once in a message', run: saysANoteOnce },
  {
    id: 'everyday-tools',
    says: 'The model can search and read at once, without looking for its tools first',
    run: async (lab) => {
      const turn = await (await lab.chat()).say();
      await turn.end();
      const loaded = turn.first.tools.map(({ name }) => name.replace(OUR_TOOL, ''));
      const missing = EVERYDAY_TOOLS.filter((name) => !loaded.includes(name));
      return unless(missing.length === 0, `it first has to look for ${missing.join(', ')}`);
    },
  },
];

const SAME_STARTS: readonly HarnessCheck[] = [
  {
    id: 'same-start-in-an-answer',
    says: 'Between two steps of an answer, nothing changes at the start of the request',
    run: async (lab) => {
      const turn = await (await lab.chat()).say();
      await readsTheGarden(turn);
      await turn.end();
      return staysTheSame(lab, turn.first, turn.requests.at(-1) as ModelRequest);
    },
  },
  {
    id: 'same-start-next-message',
    says: 'The next message of a chat keeps everything before it as it was',
    run: async (lab) => staysTheSame(lab, ...(await twoMessages(lab, readsTheGarden))),
  },
  {
    id: 'same-start-after-memory',
    says: 'A new memory does not make the server read the chat again',
    run: async (lab) => {
      const memory = { text: MEMORY_TEXT.tea, topic: MEMORY_TEXT.habits };
      return staysTheSame(lab, ...(await twoMessages(lab, (turn) => turn.call('remember', memory))));
    },
  },
  {
    id: 'same-start-after-other-chat',
    says: 'Another chat does not make the server read this one again',
    run: async (lab) => {
      const otherChat = async (): Promise<void> => {
        const turn = await (await lab.chat()).say(MESSAGE.third);
        await turn.end(ANSWER.second);
      };

      return staysTheSame(lab, ...(await twoMessages(lab, readsTheGarden, otherChat)));
    },
  },
  {
    id: 'same-start-in-a-new-chat',
    says: 'Two chats begin with the same tools and the same rules',
    run: async (lab) => {
      const [first, second] = [await lab.chat(), await lab.chat()];
      const one = await first.say(MESSAGE.first);
      await one.end();
      const two = await second.say(MESSAGE.first);
      await two.end();
      return staysTheSame(lab, one.first, two.first);
    },
  },
];

export const PROMPT_CHECKS: HarnessGroup = { name: HARNESS_GROUP.prompt, checks: [...SIZES, ...SAME_STARTS] };

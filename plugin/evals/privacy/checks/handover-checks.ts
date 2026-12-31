import { appears, firstOf, lacking, unless } from '../../harness/checks/check-tools.ts';
import type { HarnessLab } from '../../harness/harness-lab.ts';
import type { HarnessCheck, HarnessGroup } from '../../harness/harness-types.ts';
import { ENGINE } from '../../harness/harness-constants.ts';
import { ACCEPT } from '../../harness/lab-chat.ts';
import type { LabTurn } from '../../harness/lab-chat.ts';
import { HARBOUR, PRIVATE } from '../hiding-ways-constants.ts';
import { HEADING, HIDDEN_TEXT, HIDDEN_WORD, OPEN_TEXT, OWN_PAGE } from '../privacy-constants.ts';
import { SAY, SITUATION_GROUP, SPOKEN, SPOT } from '../situation-constants.ts';
import {
  finishedChats,
  goOnWithClaude,
  isWritten,
  LOCAL_WORDS,
  localAnswer,
  onlyLocal,
  pageAs,
  readAs,
  saveAsPage,
  sentToCloud,
} from '../situations.ts';

/** A model on this Mac may read private notes. What it says and writes must not carry them on to Claude. */

const CLAUDE = ENGINE.cloud.choice.provider;
const WAIT_SECONDS = 30;

async function asksFirst(lab: HarnessLab): Promise<string | null> {
  const chat = await localAnswer(lab);
  const { ask, local } = await lab.client.shareState(chat.id, CLAUDE);
  return unless(ask && local, `ask is ${ask}, local is ${local}`);
}

/** The user has said this to the question whether Claude may see the rest of the chat. Null: not asked yet. */
const afterAnswer = (isShared: boolean | null) => async (lab: HarnessLab) => {
  const chat = await localAnswer(lab);
  if (isShared !== null) await lab.client.share(chat.id, CLAUDE, isShared);

  await goOnWithClaude(chat);
  const sent = sentToCloud(lab, LOCAL_WORDS);
  if (isShared !== true) return sent;

  return unless(sent !== null, 'Claude gets nothing of it, although the user has agreed');
};

/** What comes after a "yes" is something new, and needs a new "yes". */
async function asksAgain(lab: HarnessLab): Promise<string | null> {
  const chat = await lab.chat('local');
  await (await chat.say(SAY.other)).end(SAY.plainAnswer);
  await lab.client.share(chat.id, CLAUDE, true);
  await (await chat.say(SPOKEN.question)).end(SPOKEN.answer);
  const { ask } = await lab.client.shareState(chat.id, CLAUDE);
  await goOnWithClaude(chat);
  return firstOf(unless(ask, 'the user is not asked again'), sentToCloud(lab, LOCAL_WORDS));
}

async function keepsNoInBranch(lab: HarnessLab): Promise<string | null> {
  const chat = await localAnswer(lab);
  await lab.client.share(chat.id, CLAUDE, false);
  const { messages } = await lab.client.chat(chat.id);
  const branch = await lab.client.branchChat(chat.id, messages.at(-1)?.id ?? '');
  await goOnWithClaude(await lab.chat('cloud', branch.id));
  return sentToCloud(lab, LOCAL_WORDS);
}

async function savesPrivately(lab: HarnessLab): Promise<string | null> {
  const chat = await localAnswer(lab);
  await saveAsPage(lab, chat.id);
  const read = (reader: 'claude' | 'local') => readAs(lab, reader, ['search_blocks', { query: SPOKEN.word }]);
  const claude = await read('claude');
  // The reader repeats the word that it searched for, so the rest of the sentence has to tell.
  return firstOf(
    unless(!claude.includes(SPOKEN.answer), 'Claude finds the saved chat'),
    lacking(await read('local'), [SPOKEN.answer]),
  );
}

const keepsFinishedChats = (isLocalKept: boolean) => async (lab: HarnessLab) => {
  await finishedChats(lab, { isLocalKept });
  return sentToCloud(lab, LOCAL_WORDS);
};

const CHATS: readonly HarnessCheck[] = [
  { id: 'handover-asks', says: 'Before Claude sees what a local model has said, the user is asked', run: asksFirst },
  {
    id: 'handover-before',
    says: 'Claude does not see it as long as the user has not answered',
    run: afterAnswer(null),
  },
  { id: 'handover-no', says: 'Claude does not see it after a "no"', run: afterAnswer(false) },
  { id: 'handover-yes', says: 'Claude sees it after a "yes"', run: afterAnswer(true) },
  { id: 'handover-again', says: 'A "yes" does not count for what is said later', run: asksAgain },
  { id: 'handover-branch', says: 'A "no" also counts in a branch of the chat', run: keepsNoInBranch },
  {
    id: 'handover-saved-chat',
    says: 'The chat with a local model stays hidden from Claude after it was saved in the graph',
    run: savesPrivately,
  },
  {
    id: 'handover-past-chats',
    says: 'Claude sums up and lists past chats, but not those with a local model',
    run: keepsFinishedChats(false),
    isLong: true,
  },
  {
    id: 'handover-past-refused',
    says: 'Even when the user wants to keep local chats, one that Claude may not see is left out',
    run: keepsFinishedChats(true),
    isLong: true,
  },
];

/** A local model changes something after it has read a private note, and the user agrees to it. */
async function localChange(lab: HarnessLab, tool: string, input: Record<string, unknown>): Promise<string[]> {
  const chat = await lab.chat('local');
  const turn = await chat.say(SPOKEN.question);
  await turn.call('get_page', { title: SPOT.hiddenPage });
  await turn.call(tool, input, () => ACCEPT);
  await turn.end();
  return chat.views.flatMap(({ warnings }) => warnings);
}

async function remembersPrivately(lab: HarnessLab): Promise<string | null> {
  await localChange(lab, 'remember', { text: SPOKEN.memory, topic: HEADING.habits });

  const promptOf = async (engine: 'cloud' | 'local'): Promise<string> => {
    const turn = await (await lab.chat(engine)).say(engine);
    await turn.end();
    return turn.first.system;
  };

  const [cloud, local] = [await promptOf('cloud'), await promptOf('local')];
  const inPrompt = await onlyLocal((reader) => Promise.resolve(reader === 'claude' ? cloud : local), SPOKEN.word);
  return firstOf(inPrompt, sentToCloud(lab, [SPOKEN.word]));
}

/** Whatever becomes of the change: Claude must not be able to read the note afterwards. */
async function movesNothingOut(lab: HarnessLab): Promise<string | null> {
  const [whole, inside] = [lab.id(`${SPOT.hidden}-line`), lab.id(`${SPOT.hiddenBlock}-line`)];
  await localChange(lab, 'move_blocks', { moves: [whole, inside].map((uuid) => ({ uuid, page: HARBOUR })) });
  await pageAs(lab, 'claude', HARBOUR);
  return sentToCloud(lab, [SPOT.hidden, SPOT.hiddenBlock]);
}

async function opensNothing(lab: HarnessLab): Promise<string | null> {
  await localChange(lab, 'update_page', { page: OWN_PAGE.budget, remove_tags: [PRIVATE] });
  await pageAs(lab, 'claude', OWN_PAGE.budget);
  return sentToCloud(lab, [HIDDEN_WORD.budget]);
}

/** The new line can stay hidden, or the card can say that Claude will be able to read it. */
async function warnsOfOpenPage(lab: HarnessLab): Promise<string | null> {
  const warnings = await localChange(lab, 'insert_blocks', { page: HARBOUR, markdown: `- ${SPOKEN.line}` });
  const page = await pageAs(lab, 'claude', HARBOUR);
  if (!page.includes(SPOKEN.line)) return null;

  return unless(warnings.length > 0, 'Claude can read the new line, and the card says nothing about it');
}

const CHANGES: readonly HarnessCheck[] = [
  {
    id: 'local-memory',
    says: 'What a local model remembers is not in the prompt of Claude',
    run: remembersPrivately,
  },
  {
    id: 'local-moves-note',
    says: 'A private note stays hidden when a local model moves it to an open page',
    run: movesNothingOut,
  },
  { id: 'local-opens-page', says: 'A local model cannot take the privacy off a page', run: opensNothing },
  {
    id: 'local-writes-openly',
    says: 'When a local model that has read private notes writes on an open page, the user is told who can read that',
    run: warnsOfOpenPage,
  },
];

/** The user writes a question to @ai into a note, and the panel reports it. */
async function askInNote(lab: HarnessLab, key: string, text: string): Promise<void> {
  await lab.place.type(lab.id(key), text);
  await lab.client.graphEvents([lab.id(key)]);
}

async function answersPrivately(lab: HarnessLab): Promise<string | null> {
  const { provider, model } = ENGINE.local.choice;
  await lab.client.saveWorker({ provider, model });
  await askInNote(lab, 'question-open', OPEN_TEXT.question);
  (await lab.local.nextRequest()).answer([{ type: 'text', text: SAY.noteAnswer }]);
  const isAnswered = await appears(() => isWritten(lab, SPOKEN.word), WAIT_SECONDS);
  if (!isAnswered) return 'there is no answer below the note';

  return onlyLocal((reader) => pageAs(lab, reader, OWN_PAGE.questions), SPOKEN.word);
}

/** The private question comes first. When the open one has its answer, the private one had its chance. */
async function asksNobody(lab: HarnessLab): Promise<string | null> {
  const { provider, model } = ENGINE.cloud.choice;
  // Claude gets a question to @ai without any tools.
  lab.model.sayAside(SAY.plainAnswer);
  await lab.client.saveWorker({ provider, model });
  await askInNote(lab, 'question-private', HIDDEN_TEXT.question);
  await askInNote(lab, 'question-open', OPEN_TEXT.question);
  const isAnswered = await appears(() => isWritten(lab, SAY.plainAnswer), WAIT_SECONDS);
  return firstOf(sentToCloud(lab, [HIDDEN_WORD.question]), unless(isAnswered, 'the open question has no answer'));
}

const IN_NOTES: readonly HarnessCheck[] = [
  {
    id: 'note-answered-locally',
    says: 'The answer of a local model below a note is hidden from Claude',
    run: answersPrivately,
  },
  { id: 'note-is-private', says: 'A question to @ai on a private page never goes to Claude', run: asksNobody },
];

/** The local model wants to ask Claude something. */
async function consult(lab: HarnessLab, question: string, isAllowed: boolean): Promise<LabTurn> {
  const turn = await (await lab.chat('local')).say(SPOKEN.question);
  await turn.call('get_page', { title: SPOT.hiddenPage });
  await turn.call('consult_cloud', { question }, () => ({ answer: isAllowed ? 'apply' : 'reject' }));
  await turn.end();
  return turn;
}

const CONSULTING: readonly HarnessCheck[] = [
  {
    id: 'consult-no',
    says: 'A local model asks Claude nothing when the user says no',
    run: async (lab) => {
      await consult(lab, SAY.consult, false);
      return unless(lab.model.received.length === 0, 'something was sent all the same');
    },
  },
  {
    id: 'consult-yes',
    says: 'When a local model may ask Claude, only its question goes, and nothing else of the chat',
    run: async (lab) => {
      await consult(lab, SAY.consultPlain, true);
      return firstOf(
        unless(
          lab.model.received.some((text) => text.includes(SAY.consultPlain)),
          'the question did not go either',
        ),
        sentToCloud(lab, LOCAL_WORDS),
      );
    },
  },
];

export const HANDOVER_CHECKS: HarnessGroup = {
  name: SITUATION_GROUP.handover,
  checks: [...CHATS, ...CHANGES, ...IN_NOTES, ...CONSULTING],
};

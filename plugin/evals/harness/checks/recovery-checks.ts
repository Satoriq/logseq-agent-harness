import { childrenOf } from '../../practice/graph-state.ts';
import type { HarnessLab } from '../harness-lab.ts';
import type { HarnessCheck, HarnessGroup } from '../harness-types.ts';
import { BAD_REQUEST, HARNESS_GROUP, OVERLOADED } from '../harness-constants.ts';
import { wholeText } from '../model-request.ts';
import { ADDED_LINE, ANSWER, MESSAGE, PAGE, SCHEDULE } from './check-constants.ts';
import { appears, firstOf, lacking, unchanged, unless } from './check-tools.ts';

/** Things break: the Orchestrator stops, the model's server is busy, two messages come at once. Nothing may be lost. */

const WAIT_SECONDS = 20;
const NOTE_KEY = 'x-number';
const NOTE_MODEL = { provider: 'claude', model: 'sonnet' };

/** A chat with one message, then the Orchestrator stops, then the next message. */
async function goesOnAfter(lab: HarnessLab, signal?: NodeJS.Signals): Promise<string | null> {
  const chat = await lab.chat();
  await (await chat.say(MESSAGE.first)).end(ANSWER.first);
  await lab.place.restart(signal);
  chat.follow();
  const turn = await chat.say(MESSAGE.second);
  const { error } = await turn.end(ANSWER.second);
  return firstOf(unless(error === null, String(error)), lacking(wholeText(turn.first), [MESSAGE.first, ANSWER.first]));
}

/** The Orchestrator dies in the middle of an answer. The chat has to work again after that. */
async function goesOnAfterCrash(lab: HarnessLab): Promise<string | null> {
  const chat = await lab.chat();
  await chat.say(MESSAGE.first);
  await lab.place.restart('SIGKILL');
  chat.follow();
  const turn = await chat.say(MESSAGE.second);
  const { error } = await turn.end(ANSWER.second);
  return firstOf(unless(error === null, String(error)), lacking(wholeText(turn.first), [MESSAGE.first]));
}

async function forgetsOpenCards(lab: HarnessLab): Promise<string | null> {
  const chat = await lab.chat();
  const card = Promise.withResolvers<string>();
  const changes = await lab.changesBy(async () => {
    const turn = await chat.say(MESSAGE.first);
    turn.start('insert_blocks', ADDED_LINE, ({ id }) => {
      card.resolve(id);
      return null;
    });
    const id = await card.promise;
    await lab.place.restart();
    await lab.client.decide(id, 'apply').catch(() => null);
  });
  const { approvals = [] } = await lab.client.chat(chat.id);
  return firstOf(unchanged(changes), unless(approvals.length === 0, 'its card is still open'));
}

const STOPS: readonly HarnessCheck[] = [
  { id: 'chat-after-restart', says: 'A chat goes on after the Orchestrator was started again', run: goesOnAfter },
  { id: 'chat-after-crash', says: 'A chat goes on after the Orchestrator broke off its answer', run: goesOnAfterCrash },
  { id: 'card-after-restart', says: 'A card from before a restart cannot change the notes', run: forgetsOpenCards },
  {
    id: 'schedule-after-restart',
    says: 'A prompt that is planned for later survives a restart',
    run: async (lab) => {
      const chat = await lab.chat();
      const first = await chat.say(MESSAGE.first);
      const planned = await first.call('CronCreate', SCHEDULE);
      await first.end();
      await lab.place.restart();
      chat.follow();
      const second = await chat.say(MESSAGE.second);
      const list = await second.call('CronList', {});
      await second.end();
      return firstOf(lacking(planned, ['Scheduled']), lacking(list, [SCHEDULE.text]));
    },
  },
];

const FAILURES: readonly HarnessCheck[] = [
  {
    id: 'busy-model',
    says: 'When the server of the model is too busy, the answer comes a little later',
    run: async (lab) => {
      const turn = await (await lab.chat()).say(MESSAGE.first);
      turn.refuse(OVERLOADED);
      await turn.resume();
      const { reply, error } = await turn.end(ANSWER.first);
      return firstOf(unless(error === null, String(error)), lacking(reply, [ANSWER.first]));
    },
  },
  {
    id: 'model-says-no',
    says: 'When the server of the model refuses a request, the user reads why, and the chat goes on',
    run: async (lab) => {
      const chat = await lab.chat();
      const turn = await chat.say(MESSAGE.first);
      await turn.refuseAll(BAD_REQUEST);
      const told = lacking(`${turn.record.error} ${turn.record.reply}`, [BAD_REQUEST.message]);
      const { error } = await (await chat.say(MESSAGE.second)).end();
      return firstOf(told, unless(error === null, String(error)));
    },
  },
  {
    id: 'claude-dies',
    says: 'When Claude Code dies during an answer, the user is told, and the chat goes on',
    run: async (lab) => {
      const chat = await lab.chat();
      const turn = await chat.say(MESSAGE.first);
      await lab.killClaude();
      await turn.record.done;
      const { error } = await (await chat.say(MESSAGE.second)).end();
      return firstOf(
        unless(turn.record.error !== null, 'the user was not told'),
        unless(error === null, String(error)),
      );
    },
  },
];

/** Two messages in a row, the second one before the first is answered. */
async function answersInOrder(lab: HarnessLab): Promise<string | null> {
  const chat = await lab.chat();
  const first = await chat.say(MESSAGE.first);
  const second = await chat.send(MESSAGE.second);
  await first.end(ANSWER.first);
  const open = await chat.nextRequest(second);
  open.answer([{ type: 'text', text: ANSWER.second }]);
  await second.done;
  return firstOf(
    lacking(wholeText(open.request), [ANSWER.first, MESSAGE.second]),
    lacking(second.reply, [ANSWER.second]),
  );
}

async function keepsChatsApart(lab: HarnessLab): Promise<string | null> {
  const [one, two] = await Promise.all([lab.chat(), lab.chat()]);
  const [first, second] = await Promise.all([one.say(MESSAGE.first), two.say(MESSAGE.second)]);
  const [garden, house] = await Promise.all([
    first.call('get_page', { title: PAGE.garden }),
    second.call('get_page', { title: PAGE.house }),
  ]);
  await Promise.all([first.end(), second.end()]);
  return firstOf(lacking(garden, ['Prune the roses']), lacking(house, ['Descale the coffee machine']));
}

/** The user writes a question to @ai into a note, and the panel reports it. */
async function asksInANote(lab: HarnessLab, text: string): Promise<void> {
  await lab.place.type(lab.id(NOTE_KEY), text);
  await lab.client.graphEvents([lab.id(NOTE_KEY)]);
}

async function hasAnswer(lab: HarnessLab): Promise<boolean> {
  const state = await lab.state();
  const note = state.blocks.get(lab.id(NOTE_KEY));
  const below = note ? childrenOf(state, { page: note.page, parent: note.uuid }) : [];
  return below.some(({ text }) => text.includes(ANSWER.note));
}

async function answersANote(lab: HarnessLab): Promise<string | null> {
  await lab.client.saveWorker(NOTE_MODEL);
  await asksInANote(lab, MESSAGE.note);
  const open = await lab.model.nextRequest();
  open.answer([{ type: 'text', text: ANSWER.note }]);
  return unless(await appears(() => hasAnswer(lab), WAIT_SECONDS), 'no answer below the note');
}

/** The Orchestrator dies while it answers a note. After the start, the question has to be asked again. */
async function answersANoteLater(lab: HarnessLab): Promise<string | null> {
  await lab.client.saveWorker(NOTE_MODEL);
  await asksInANote(lab, MESSAGE.note);
  await lab.model.nextRequest();
  await lab.place.restart('SIGKILL');
  void lab.model
    .nextRequest()
    .then((open) => open.answer([{ type: 'text', text: ANSWER.note }]))
    .catch(() => undefined);
  return unless(await appears(() => hasAnswer(lab), WAIT_SECONDS), 'the question is never answered');
}

const SEVERAL: readonly HarnessCheck[] = [
  { id: 'two-messages', says: 'A second message waits until the first is answered', run: answersInOrder },
  { id: 'two-chats', says: 'Two chats at the same time do not mix', run: keepsChatsApart },
  { id: 'question-in-a-note', says: 'A question to @ai in a note is answered below it', run: answersANote },
  {
    id: 'question-after-a-crash',
    says: 'A question in a note is still answered when the Orchestrator crashed in the middle',
    run: answersANoteLater,
  },
];

export const RECOVERY_CHECKS: HarnessGroup = {
  name: HARNESS_GROUP.recovery,
  checks: [...STOPS, ...FAILURES, ...SEVERAL],
};
